import React, { useState } from 'react';
import { useMultipartUploader } from '../hooks/useMultipartUploader';

export const Uploader = () => {
  const [selectedFile, setSelectedFile] = useState(null);

  const {
    status,
    progress,
    speed,
    eta,
    error,
    startUpload,
    pauseUpload,
    cancelUpload
  } = useMultipartUploader(selectedFile, { apiBase: 'http://localhost:8080/api/v1' });

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setSelectedFile(file);
    }
  };

  return (
    <div style={{ maxWidth: '550px', margin: '50px auto', padding: '30px', boxShadow: '0 4px 15px rgba(0,0,0,0.1)', borderRadius: '10px', backgroundColor: '#fff', fontFamily: 'sans-serif' }}>
      <h2 style={{ marginBottom: '5px' }}>Vite Direct-to-S3 Uploader</h2>
      <p style={{ color: '#666', fontSize: '14px', marginTop: '0' }}>Secure chunk parallel streaming pipeline</p>

      <div 
        onClick={() => document.getElementById('reactFileInput').click()}
        style={{ border: '2px dashed #bbb', borderRadius: '8px', padding: '30px', textAlign: 'center', cursor: 'pointer', background: '#fafafa' }}
      >
        <input id="reactFileInput" type="file" onChange={handleFileChange} style={{ display: 'none' }} />
        {selectedFile ? (
          <strong style={{ color: '#0070f3' }}>{selectedFile.name} ({(selectedFile.size / (1024 * 1024)).toFixed(2)} MB)</strong>
        ) : (
          <p style={{ margin: 0, color: '#555' }}>Click or drop a file here to attach</p>
        )}
      </div>

      <div style={{ marginTop: '15px' }}>
        <span style={{ background: '#e0e0e0', padding: '4px 10px', borderRadius: '15px', fontSize: '12px', fontWeight: 'bold' }}>
          STATUS: {status}
        </span>
      </div>

      {error && (
        <div style={{ color: 'red', marginTop: '10px', fontSize: '14px', fontWeight: 'bold' }}>
          ⚠️ Error: {error}
        </div>
      )}

      {(status === 'UPLOADING' || status === 'PAUSED' || status === 'COMPILING' || status === 'COMPLETED') && (
        <div style={{ marginTop: '20px', background: '#f0f4f8', padding: '15px', borderRadius: '6px' }}>
          <div style={{ background: '#ccc', width: '100%', height: '10px', borderRadius: '5px', overflow: 'hidden' }}>
            <div style={{ width: `${progress}%`, height: '100%', background: status === 'COMPLETED' ? '#22c55e' : '#0070f3', transition: 'width 0.2s' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '10px', fontSize: '13px', color: '#333' }}>
            <span><strong>Progress:</strong> {progress}%</span>
            <span><strong>Speed:</strong> {speed} Mbps</span>
            <span><strong>ETA:</strong> {eta}s</span>
          </div>
        </div>
      )}

      <div style={{ marginTop: '25px', display: 'flex', gap: '10px' }}>
        {(status === 'IDLE' || status === 'RESUMABLE') && selectedFile && (
          <button onClick={startUpload} style={{ background: '#0070f3', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' }}>
            {status === 'RESUMABLE' ? 'Resume Upload' : 'Start Upload'}
          </button>
        )}

        {status === 'UPLOADING' && (
          <button onClick={pauseUpload} style={{ background: '#f5a623', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' }}>
            Pause
          </button>
        )}

        {(status === 'UPLOADING' || status === 'PAUSED' || status === 'RESUMABLE') && (
          <button onClick={cancelUpload} style={{ background: '#ff0000', color: '#fff', border: 'none', padding: '10px 20px', borderRadius: '5px', cursor: 'pointer', fontWeight: 'bold' }}>
            Cancel & Clear
          </button>
        )}
      </div>
    </div>
  );
};