import { describe, expect, it, vi } from "vitest";
import { createMediaApp } from "./server.js";
import type { ImageProvider, VideoProvider } from "./providers.js";

const videoProvider: VideoProvider = {
  name: "seedance",
  textToVideo: vi.fn(async () => ({ providerJobId: "video-job-1" })),
  parseWebhook: vi.fn(() => ({
    providerJobId: "video-job-1",
    status: "completed" as const,
    resultUrls: { raw: "s3://raw/video.mp4" }
  }))
};

const imageProvider: ImageProvider = {
  name: "fal_flux",
  generate: vi.fn(async () => ({ urls: ["s3://actor/image.png"] }))
};

const scenePlan = {
  totalDurationSec: 8,
  aspectRatio: "9:16" as const,
  persona: {
    name: "Presenter",
    ageRange: "25-34",
    vibe: "practical creator",
    setting: "home office",
    visualDescription: "casual desk setup",
    angle: "demonstration"
  },
  styleFlags: { handheldIphoneAesthetic: true, aigcLabeled: true as const },
  scenes: [
    {
      sceneNumber: 1,
      durationSec: 8,
      cameraFrame: "medium",
      action: "Show the product on a desk."
    }
  ]
};

const product = {
  title: "Desk Stand",
  niche: "workspace",
  substantiatedClaims: []
};

describe("media app", () => {
  it("uses injected image provider mocks without network adapters", async () => {
    const app = createMediaApp({ imageProvider, logger: false });

    const response = await app.inject({
      method: "POST",
      url: "/images/generate-actor",
      payload: { prompt: "Actor at desk", n: 1 }
    });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({
      provider: "fal_flux",
      urls: ["s3://actor/image.png"],
      aigcLabel: true
    });
    expect(imageProvider.generate).toHaveBeenCalledWith({ prompt: "Actor at desk", n: 1, refImageUrl: undefined });
  });

  it("uses injected video provider mocks and generated compliant prompt", async () => {
    const app = createMediaApp({ videoProvider, logger: false });

    const response = await app.inject({
      method: "POST",
      url: "/videos/generate",
      payload: {
        plan: scenePlan,
        product,
        webhookUrl: "https://example.test/webhook",
        seed: 10
      }
    });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({
      provider: "seedance",
      providerJobId: "video-job-1",
      aigcLabel: true
    });
    expect(videoProvider.textToVideo).toHaveBeenCalledWith(
      expect.objectContaining({
        aspectRatio: "9:16",
        durationSec: 8,
        seed: 10,
        webhookUrl: "https://example.test/webhook",
        prompt: expect.stringContaining("#AIGC")
      })
    );
  });

  it("can wait for a generated video URL before returning", async () => {
    const syncVideoProvider: VideoProvider = {
      ...videoProvider,
      textToVideo: vi.fn(async () => ({ providerJobId: "video-job-sync" })),
      waitForResult: vi.fn(async () => ({
        providerJobId: "video-job-sync",
        status: "completed" as const,
        resultUrls: { raw: "https://video.example/final.mp4" }
      }))
    };
    const app = createMediaApp({ videoProvider: syncVideoProvider, logger: false });

    const response = await app.inject({
      method: "POST",
      url: "/videos/generate-sync",
      payload: {
        plan: scenePlan,
        product,
        webhookUrl: "https://example.test/webhook",
        seed: 10,
        pollIntervalMs: 1,
        timeoutMs: 50
      }
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      provider: "seedance",
      providerJobId: "video-job-sync",
      resultUrls: { raw: "https://video.example/final.mp4" },
      aigcLabel: true
    });
  });

  it("surfaces a failed synchronous video generation", async () => {
    const syncVideoProvider: VideoProvider = {
      ...videoProvider,
      textToVideo: vi.fn(async () => ({ providerJobId: "video-job-failed" })),
      waitForResult: vi.fn(async () => ({
        providerJobId: "video-job-failed",
        status: "failed" as const,
        error: "moderated"
      }))
    };
    const app = createMediaApp({ videoProvider: syncVideoProvider, logger: false });

    const response = await app.inject({
      method: "POST",
      url: "/videos/generate-sync",
      payload: { plan: scenePlan, product }
    });

    expect(response.statusCode).toBe(502);
    expect(response.json()).toMatchObject({
      provider: "seedance",
      providerJobId: "video-job-failed",
      code: "VIDEO_GENERATION_FAILED"
    });
  });

  it("rejects webhooks with an invalid configured secret", async () => {
    const app = createMediaApp({ videoProvider, webhookSecret: "secret", logger: false });

    const response = await app.inject({
      method: "POST",
      url: "/webhooks/seedance",
      headers: { "x-adforge-webhook-secret": "wrong" },
      payload: { providerJobId: "video-job-1" }
    });

    expect(response.statusCode).toBe(401);
    expect(videoProvider.parseWebhook).not.toHaveBeenCalled();
  });

  it("accepts unsigned webhooks when no secret is configured", async () => {
    const app = createMediaApp({ videoProvider, logger: false });

    const response = await app.inject({
      method: "POST",
      url: "/webhooks/seedance",
      payload: { providerJobId: "video-job-1" }
    });

    expect(response.statusCode).toBe(202);
    expect(response.json()).toEqual({
      accepted: true,
      provider: "seedance",
      job: {
        providerJobId: "video-job-1",
        status: "completed",
        resultUrls: { raw: "s3://raw/video.mp4" }
      }
    });
  });
});
