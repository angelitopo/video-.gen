import { describe, expect, it } from "vitest";
import {
  assertBucketName,
  buckets,
  buildObjectKey,
  createObjectRef,
  normalizeObjectKey,
  parseObjectUri
} from "./index.js";

describe("storage object helpers", () => {
  it("accepts declared buckets and rejects unknown buckets", () => {
    expect(assertBucketName("uploads")).toBe(buckets.uploads);
    expect(() => assertBucketName("unknown")).toThrow("Unsupported storage bucket");
  });

  it("normalizes object keys for mocked provider-free flows", () => {
    expect(normalizeObjectKey("/campaign-1//raw clip.mp4")).toBe("campaign-1/raw-clip.mp4");
    expect(normalizeObjectKey("campaign-1/../raw.mp4")).toBe("campaign-1/raw.mp4");
    expect(() => normalizeObjectKey("")).toThrow("Object key is required");
  });

  it("builds deterministic object keys from path parts", () => {
    expect(buildObjectKey("campaign-1", "scripts", "draft 1.json")).toBe("campaign-1/scripts/draft-1.json");
  });

  it("round-trips bucket/key refs without credentials", () => {
    const ref = createObjectRef({ bucket: "final", key: "/campaign-1/final.mp4" });

    expect(ref).toEqual({
      bucket: buckets.final,
      key: "campaign-1/final.mp4",
      uri: "s3://final/campaign-1/final.mp4"
    });
    expect(parseObjectUri(ref.uri)).toEqual(ref);
    expect(() => parseObjectUri("https://example.test/final.mp4")).toThrow("Unsupported object URI");
  });
});
