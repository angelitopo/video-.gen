import { AssetDownloadButton } from "./AssetDownloadButton";
import { assetPreviewUrl, isVideoAsset, selectPrimaryVideoAsset, type AssetPreviewItem } from "./assetPreviewModel";

export function AssetPreview({ assets }: { assets: AssetPreviewItem[] }) {
  if (assets.length < 1) {
    return <div className="empty-state">No generated assets yet.</div>;
  }

  const primaryVideo = selectPrimaryVideoAsset(assets);
  const otherAssets = assets.filter((asset) => asset !== primaryVideo);

  return (
    <div className="asset-preview-layout">
      {primaryVideo?.id ? (
        <div className="asset-video-preview">
          <video
            controls
            playsInline
            preload="metadata"
            src={assetPreviewUrl(primaryVideo.id)}
          />
          <div className="asset-preview-meta">
            <div>
              <strong>{primaryVideo.kind.replace("_", " ")}</strong>
              <span>{primaryVideo.objectKey}</span>
            </div>
            <AssetDownloadButton assetId={primaryVideo.id} />
          </div>
        </div>
      ) : (
        <div className="empty-state">No video preview is ready yet.</div>
      )}
      {otherAssets.length > 0 ? (
        <div className="asset-list compact">
          {otherAssets.map((asset) => (
            <div className="asset-row" key={asset.id ?? asset.objectKey}>
              <div>
                <strong>{asset.kind.replace("_", " ")}</strong>
                <span>{asset.objectKey}</span>
              </div>
              {asset.id ? <AssetDownloadButton assetId={asset.id} /> : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
