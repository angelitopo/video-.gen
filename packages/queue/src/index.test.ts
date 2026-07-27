import { describe, expect, it } from "vitest";
import {
  assertQueuePayload,
  createPipelineJobId,
  queueNames,
  validateQueuePayload
} from "./index.js";

describe("queue payload validation", () => {
  it("accepts valid typed payloads", () => {
    expect(validateQueuePayload(queueNames.mediaVideo, {
      campaignId: "campaign-1",
      scenePlanId: "scene-plan-1",
      provider: "seedance"
    })).toEqual({ ok: true });
  });

  it("rejects missing or empty string fields", () => {
    expect(validateQueuePayload(queueNames.renderFinal, {
      campaignId: "campaign-1",
      mediaJobId: "",
      rawKey: "raw/video.mp4"
    })).toEqual({
      ok: false,
      reason: "render.final.mediaJobId must be a non-empty string"
    });
  });

  it("rejects unsupported provider values", () => {
    expect(validateQueuePayload(queueNames.ingestTranscribe, {
      referenceVideoId: "video-1",
      audioKey: "uploads/audio.wav",
      provider: "not-real"
    })).toEqual({
      ok: false,
      reason: "ingest.transcribe.provider must be one of: whisper, elevenlabs_scribe"
    });
  });

  it("asserts payloads with a useful error", () => {
    expect(() => assertQueuePayload(queueNames.llmPatterns, {
      campaignId: "campaign-1",
      corpusIds: []
    })).toThrow("llm.patterns.corpusIds must contain at least one item");
  });

  it("builds BullMQ-safe pipeline job IDs without colon separators", () => {
    expect(createPipelineJobId("campaign-1", queueNames.llmPatterns)).toBe("campaign-1__llm_patterns");
    expect(createPipelineJobId("campaign:1", queueNames.mediaVideo)).toBe("campaign_1__media_video");
  });
});
