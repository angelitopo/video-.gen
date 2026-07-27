import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDefaultImageProvider,
  createDefaultVideoProvider,
  createFalFluxImageProvider,
  createFalSeedanceVideoProvider,
  createHiggsfieldImageProvider,
  createHiggsfieldVideoProvider,
  parseFalQueueStatus
} from "./providers.js";

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });

describe("media providers", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps deterministic image fallback without credentials", async () => {
    const provider = createDefaultImageProvider({});

    await expect(provider.generate({ prompt: "Actor at desk", n: 2 })).resolves.toEqual({
      urls: ["mock://fal_flux/actor-at-desk/1.png", "mock://fal_flux/actor-at-desk/2.png"]
    });
  });

  it("keeps deterministic video fallback without credentials", async () => {
    const provider = createDefaultVideoProvider({});

    await expect(
      provider.textToVideo({
        prompt: "A 9:16 ad",
        durationSec: 8,
        aspectRatio: "9:16",
        webhookUrl: "https://example.test/webhook",
        seed: 5
      })
    ).resolves.toEqual({ providerJobId: "mock-seedance-a-9-16-ad-8s-5" });
  });

  it("validates fal credentials before creating real fal adapters", () => {
    expect(() => createFalSeedanceVideoProvider({ falKey: "" })).toThrow("FAL_KEY is required");
    expect(() => createFalFluxImageProvider({ falKey: "   " })).toThrow("FAL_KEY is required");
  });

  it("submits Seedance jobs to the fal queue with injected fetch", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        request_id: "fal-request-1",
        status_url: "https://queue.fal.run/fal-ai/bytedance/requests/fal-request-1/status",
        response_url: "https://queue.fal.run/fal-ai/bytedance/requests/fal-request-1"
      })
    );
    const provider = createFalSeedanceVideoProvider({ falKey: "fal-secret", fetchImpl: fetchMock });

    const result = await provider.textToVideo({
      prompt: "Make a vertical product demo",
      durationSec: 6,
      aspectRatio: "9:16",
      webhookUrl: "https://example.test/fal-hook",
      seed: 11
    });

    expect(result).toEqual({ providerJobId: "fal-request-1" });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://queue.fal.run/fal-ai/bytedance/seedance/v1/lite/text-to-video",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Key fal-secret",
          "Content-Type": "application/json"
        }),
        body: JSON.stringify({
          prompt: "Make a vertical product demo",
          duration: 6,
          aspect_ratio: "9:16",
          seed: 11,
          webhook_url: "https://example.test/fal-hook"
        })
      })
    );
  });

  it("polls fal queue results until a raw video URL is available", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/status")) {
        return jsonResponse({
          request_id: "fal-request-1",
          status: "COMPLETED",
          response_url: "https://queue.fal.run/fal-result"
        });
      }
      return jsonResponse({ video: { url: "https://fal.media/video.mp4" } });
    });
    const provider = createFalSeedanceVideoProvider({ falKey: "fal-secret", fetchImpl: fetchMock });

    await expect(provider.waitForResult?.("fal-request-1", { pollIntervalMs: 1, timeoutMs: 50 })).resolves.toEqual({
      providerJobId: "fal-request-1",
      status: "completed",
      resultUrls: { raw: "https://fal.media/video.mp4" }
    });
  });

  it("uses fal canonical queue URLs from submit when polling Seedance results", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "https://queue.fal.run/fal-ai/bytedance/seedance/v1/lite/text-to-video") {
        return jsonResponse({
          request_id: "fal-request-1",
          status_url: "https://queue.fal.run/fal-ai/bytedance/requests/fal-request-1/status",
          response_url: "https://queue.fal.run/fal-ai/bytedance/requests/fal-request-1"
        });
      }
      if (url === "https://queue.fal.run/fal-ai/bytedance/requests/fal-request-1/status") {
        return jsonResponse({ request_id: "fal-request-1", status: "COMPLETED" });
      }
      if (url === "https://queue.fal.run/fal-ai/bytedance/requests/fal-request-1") {
        return jsonResponse({ video: { url: "https://fal.media/video.mp4" } });
      }
      return jsonResponse({ code: "wrong-url", url }, 500);
    });
    const provider = createFalSeedanceVideoProvider({ falKey: "fal-secret", fetchImpl: fetchMock });

    const submitted = await provider.textToVideo({
      prompt: "Make a vertical product demo",
      durationSec: 8,
      aspectRatio: "9:16",
      webhookUrl: "https://example.test/fal-hook"
    });
    await expect(provider.waitForResult?.(submitted.providerJobId, { pollIntervalMs: 1, timeoutMs: 50 })).resolves.toEqual({
      providerJobId: "fal-request-1",
      status: "completed",
      resultUrls: { raw: "https://fal.media/video.mp4" }
    });

    expect(fetchMock).not.toHaveBeenCalledWith(
      "https://queue.fal.run/fal-ai/bytedance/seedance/v1/lite/text-to-video/requests/fal-request-1/status",
      expect.anything()
    );
  });

  it("normalizes fal queue status and webhook payloads", () => {
    expect(
      parseFalQueueStatus({
        request_id: "fal-request-1",
        status: "COMPLETED",
        response_url: "https://queue.fal.run/result"
      })
    ).toEqual({ providerJobId: "fal-request-1", status: "completed" });

    const provider = createFalSeedanceVideoProvider({
      falKey: "fal-secret",
      fetchImpl: vi.fn()
    });

    expect(
      provider.parseWebhook(
        {},
        {
          request_id: "fal-request-1",
          status: "OK",
          payload: { video: { url: "https://fal.media/video.mp4" } }
        }
      )
    ).toEqual({
      providerJobId: "fal-request-1",
      status: "completed",
      resultUrls: { raw: "https://fal.media/video.mp4" }
    });

    expect(
      provider.parseWebhook(
        {},
        {
          request_id: "fal-request-2",
          status: "ERROR",
          error: "moderated"
        }
      )
    ).toEqual({
      providerJobId: "fal-request-2",
      status: "failed",
      error: "moderated"
    });
  });

  it("validates Higgsfield credentials before creating real adapters", () => {
    expect(() => createHiggsfieldVideoProvider({ credentials: "" })).toThrow("HF_CREDENTIALS is required");
    expect(() => createHiggsfieldImageProvider({ credentials: "   " })).toThrow("HF_CREDENTIALS is required");
  });

  it("uses the Higgsfield SDK-style boundary with injected client", async () => {
    const subscribe = vi.fn(async () => ({
      request_id: "hf-request-1",
      status: "queued"
    }));
    const provider = createHiggsfieldVideoProvider({
      credentials: "hf-key:hf-secret",
      client: { subscribe }
    });

    await expect(
      provider.textToVideo({
        prompt: "Make a cinematic ad",
        durationSec: 8,
        aspectRatio: "9:16",
        webhookUrl: "https://example.test/hf-hook",
        seed: 12
      })
    ).resolves.toEqual({ providerJobId: "hf-request-1" });

    expect(subscribe).toHaveBeenCalledWith("/v1/text2video/higgsfield", {
      input: {
        prompt: "Make a cinematic ad",
        duration: 8,
        aspect_ratio: "9:16",
        seed: 12
      },
      withPolling: false,
      webhook: { url: "https://example.test/hf-hook" }
    });
  });

  it("normalizes Higgsfield image and video results", async () => {
    const imageProvider = createHiggsfieldImageProvider({
      credentials: "hf-key:hf-secret",
      client: {
        subscribe: vi.fn(async () => ({
          request_id: "hf-image-1",
          images: [{ url: "https://image.example/a.png" }, { url: "https://image.example/b.png" }]
        }))
      }
    });

    await expect(imageProvider.generate({ prompt: "Actor headshot", n: 2 })).resolves.toEqual({
      urls: ["https://image.example/a.png", "https://image.example/b.png"]
    });

    const videoProvider = createHiggsfieldVideoProvider({
      credentials: "hf-key:hf-secret",
      client: { subscribe: vi.fn() }
    });

    expect(
      videoProvider.parseWebhook(
        {},
        {
          request_id: "hf-video-1",
          status: "completed",
          video: { url: "https://video.example/raw.mp4" }
        }
      )
    ).toEqual({
      providerJobId: "hf-video-1",
      status: "completed",
      resultUrls: { raw: "https://video.example/raw.mp4" }
    });
  });
});
