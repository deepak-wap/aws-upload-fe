import { useState, useEffect, useRef } from 'react';

export const useMultipartUploader = (file, options = {}) => {
  const {
    chunkSize = 5 * 1024 * 1024, // 5MB standard S3 chunk
    concurrency = 3,
    maxRetries = 5,
    apiBase = 'http://localhost:8080/api/v1'
  } = options;

  const [status, setStatus] = useState('IDLE');
  const [progress, setProgress] = useState(0);
  const [speed, setSpeed] = useState(0);
  const [eta, setEta] = useState(0);
  const [error, setError] = useState(null);

  const statusRef = useRef(status);
  const uploadedPartsRef = useRef([]);
  const uploadRecordIdRef = useRef(null);
  const startTimeRef = useRef(null);

  const fileSignature = file ? `${file.name}-${file.size}-${file.type}` : '';

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    if (!file) {
      resetState();
      setStatus('IDLE');
      return;
    }

    const checkResumableSession = async () => {
      setStatus('INITIALIZING');
      try {
        const savedState = await window.uploadStorage.getState(fileSignature);
        if (savedState) {
          const response = await fetch(`${apiBase}/user/upload/${savedState.uploadRecordId}/status`);
          const result = await response.json();

          if (result.success && result.data.status === 'UPLOADING') {
            uploadRecordIdRef.current = savedState.uploadRecordId;
            uploadedPartsRef.current = result.data.uploadedParts;
            
            const partialProgress = Math.min(100, Math.round((result.data.uploadedParts.length * chunkSize / file.size) * 100));
            setProgress(partialProgress);
            setStatus('RESUMABLE');
            return;
          }
        }
        setStatus('IDLE');
      } catch (err) {
        console.warn("Could not sync state with server, starting fresh.", err);
        setStatus('IDLE');
      }
    };

    checkResumableSession();
  }, [file, fileSignature]);

  const startUpload = async () => {
    if (statusRef.current === 'UPLOADING') return;

    startTimeRef.current = Date.now();
    setStatus('UPLOADING');
    setError(null);

    try {
      if (!uploadRecordIdRef.current) {
        const initResponse = await fetch(`${apiBase}/user/upload/initiate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            originalFileName: file.name,
            fileSize: file.size,
            mimeType: file.type
          })
        });
        const initResult = await initResponse.json();
        if (!initResult.success) throw new Error(initResult.error);

        uploadRecordIdRef.current = initResult.data.uploadRecordId;
        await window.uploadStorage.saveState(fileSignature, { uploadRecordId: uploadRecordIdRef.current });
      }

      await runUploadPipeline();
    } catch (err) {
      handlePipelineFailure(err);
    }
  };

  const runUploadPipeline = async () => {
    const totalParts = Math.ceil(file.size / chunkSize);
    const queue = [];

    for (let i = 1; i <= totalParts; i++) {
      if (uploadedPartsRef.current.some(p => p.partNumber === i)) continue;
      queue.push(i);
    }

    const workers = Array(Math.min(concurrency, queue.length))
      .fill(null)
      .map(async () => {
        while (queue.length > 0 && statusRef.current === 'UPLOADING') {
          const partNumber = queue.shift();
          if (!partNumber) break;
          await uploadChunkWithRetry(partNumber);
        }
      });

    await Promise.all(workers);

    if (statusRef.current === 'UPLOADING') {
      await completeUploadOnServer();
    }
  };

  const uploadChunkWithRetry = async (partNumber, attempt = 1) => {
    try {
      const urlResponse = await fetch(`${apiBase}/user/upload/presign-parts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadRecordId: uploadRecordIdRef.current, partNumbers: [partNumber] })
      });
      const urlResult = await urlResponse.json();
      if (!urlResult.success) throw new Error(urlResult.error);

      const presignedUrl = urlResult.data.presignedUrls[0].url;
      const start = (partNumber - 1) * chunkSize;
      const end = Math.min(start + chunkSize, file.size);
      const chunkBlob = file.slice(start, end);

      const s3Response = await fetch(presignedUrl, { method: 'PUT', body: chunkBlob });
      if (!s3Response.ok) throw new Error(`S3 error status: ${s3Response.status}`);

      const ETag = s3Response.headers.get('ETag');
      if (!ETag) throw new Error("Missing ETag header token from S3 response.");

      uploadedPartsRef.current.push({ partNumber, ETag });
      updatePerformanceMetrics();
    } catch (err) {
      if (attempt < maxRetries && statusRef.current === 'UPLOADING') {
        const backoffDelay = 1000 * Math.pow(2, attempt);
        await new Promise(res => setTimeout(res, backoffDelay));
        return await uploadChunkWithRetry(partNumber, attempt + 1);
      } else {
        throw err;
      }
    }
  };

  const updatePerformanceMetrics = () => {
    const bitsUploaded = uploadedPartsRef.current.length * chunkSize;
    const currentProgress = Math.min(100, Math.round((bitsUploaded / file.size) * 100));

    const secondsElapsed = (Date.now() - startTimeRef.current) / 1000;
    const currentSpeedBytesPerSec = secondsElapsed > 0 ? (bitsUploaded / secondsElapsed) : 0;
    const remainingBytes = file.size - bitsUploaded;
    const calculatedETA = currentSpeedBytesPerSec > 0 ? Math.round(remainingBytes / currentSpeedBytesPerSec) : 0;

    setProgress(currentProgress);
    setSpeed(((currentSpeedBytesPerSec * 8) / (1024 * 1024)).toFixed(2));
    setEta(calculatedETA);
  };

  const pauseUpload = () => {
    setStatus('PAUSED');
  };

  const cancelUpload = async () => {
    setStatus('IDLE');
    try {
      await fetch(`${apiBase}/user/upload/abort`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadRecordId: uploadRecordIdRef.current })
      });
    } catch (e) {
      console.error("Failed to cleanly abort upload session.", e);
    }
    await window.uploadStorage.deleteState(fileSignature);
    resetState();
  };

  const completeUploadOnServer = async () => {
    setStatus('COMPILING');
    try {
      const response = await fetch(`${apiBase}/user/upload/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadRecordId: uploadRecordIdRef.current, parts: uploadedPartsRef.current })
      });
      const result = await response.json();
      if (!result.success) throw new Error(result.error);

      setStatus('COMPLETED');
      await window.uploadStorage.deleteState(fileSignature);
    } catch (err) {
      handlePipelineFailure(err);
    }
  };

  const handlePipelineFailure = (err) => {
    setStatus('FAILED');
    setError(err.message || "An unexpected error occurred.");
  };

  const resetState = () => {
    uploadRecordIdRef.current = null;
    uploadedPartsRef.current = [];
    setProgress(0);
    setSpeed(0);
    setEta(0);
  };

  return { status, progress, speed, eta, error, startUpload, pauseUpload, cancelUpload };
};