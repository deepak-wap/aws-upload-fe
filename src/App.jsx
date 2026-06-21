import { useState } from "react";
import { Uploader } from "./components/Uploader";

function App() {

  return (
    <div
      style={{
        display: "flex",
        minHeight: "100vh",
        backgroundColor: "#f4f6f9",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Uploader />
    </div>
  );
}

export default App;
