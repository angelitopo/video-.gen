export type AssetPreviewItem = {
  id?: string;
  kind: string;
  objectKey: string;
  meta?: Record<string, unknown>;
};

export function isVideoAsset(asset: AssetPreviewItem) {
  return asset.kind.includes("video") || asset.objectKey.toLowerCase().endsWith(".mp4");
}

export function selectPrimaryVideoAsset(assets: AssetPreviewItem[]) {
  return assets.find((asset) => asset.id && isVideoAsset(asset));
}

export function assetPreviewUrl(assetId: string) {
  return `/api/assets/${assetId}/preview`;
}

export function assetDownloadUrl(assetId: string) {
  return `/api/assets/${assetId}/download`;
}
