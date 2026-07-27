"use client";

import { useState } from "react";

export function AssetDownloadButton({ assetId }: { assetId: string }) {
  const [status, setStatus] = useState("Download");

  async function download() {
    setStatus("Preparing");
    const response = await fetch(`/api/assets/${assetId}/download`, { credentials: "include", cache: "no-store" });
    if (!response.ok) {
      setStatus(response.status === 401 ? "Sign in" : "Unavailable");
      return;
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "adforge-video.mp4";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setStatus("Ready");
  }

  return (
    <button type="button" className="asset-download-button" onClick={download}>
      {status}
    </button>
  );
}
