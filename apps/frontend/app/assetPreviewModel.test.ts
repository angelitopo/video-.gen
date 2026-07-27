import { describe, expect, it } from "vitest";
import { assetDownloadUrl, assetPreviewUrl, isVideoAsset, selectPrimaryVideoAsset } from "./assetPreviewModel";

describe("asset preview model", () => {
  it("recognizes final video assets from kind and file extension", () => {
    expect(isVideoAsset({ kind: "final_video", objectKey: "campaign/final/ad.mp4" })).toBe(true);
    expect(isVideoAsset({ kind: "asset", objectKey: "campaign/final/ad.MP4" })).toBe(true);
    expect(isVideoAsset({ kind: "actor_image", objectKey: "campaign/actor.png" })).toBe(false);
  });

  it("selects the first previewable video asset with an id", () => {
    const selected = selectPrimaryVideoAsset([
      { kind: "final_video", objectKey: "missing-id.mp4" },
      { id: "asset-1", kind: "actor_image", objectKey: "actor.png" },
      { id: "asset-2", kind: "final_video", objectKey: "ad.mp4" }
    ]);

    expect(selected?.id).toBe("asset-2");
  });

  it("builds relative owner API routes for every asset id", () => {
    expect(assetPreviewUrl("asset-1")).toBe("/api/assets/asset-1/preview");
    expect(assetDownloadUrl("asset-1")).toBe("/api/assets/asset-1/download");
  });
});
