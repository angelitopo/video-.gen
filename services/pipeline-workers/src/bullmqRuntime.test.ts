import { describe, expect, it } from "vitest";
import { queueNames, type QueueName } from "@adforge/queue";
import { createBullMqRuntime } from "./bullmqRuntime.js";

describe("BullMQ runtime", () => {
  it("registers every queue and chains the mocked campaign pipeline", async () => {
    const processors = new Map<QueueName, (job: { data: unknown }) => Promise<unknown>>();
    const enqueued: Array<{ queueName: QueueName; data: unknown; jobId?: string }> = [];
    const recorderCalls: string[] = [];
    const runtime = createBullMqRuntime({
      log: () => undefined,
      recorder: {
        async started(queueName) {
          recorderCalls.push(`started:${queueName}`);
        },
        async completed(queueName) {
          recorderCalls.push(`completed:${queueName}`);
        },
        async failed(queueName) {
          recorderCalls.push(`failed:${queueName}`);
        }
      },
      async videoGenerator(input) {
        return {
          assetKey: `${input.campaignId}/final/ad.mp4`,
          rawUrl: "mock://unit-test/video.mp4",
          provider: input.provider,
          providerJobId: "video-job-1",
          durationSec: 8
        };
      },
      queueFactory: (queueName) => ({
        async add(_name, data, options) {
          enqueued.push({ queueName, data, jobId: options?.jobId });
        },
        async close() {
          return undefined;
        }
      }),
      workerFactory: (queueName, processor) => {
        processors.set(queueName, processor as (job: { data: unknown }) => Promise<unknown>);
        return {
          on() {
            return this;
          },
          async close() {
            return undefined;
          }
        };
      }
    });

    expect(processors.size).toBe(Object.values(queueNames).length);

    await processors.get(queueNames.llmPatterns)?.({
      data: { campaignId: "campaign-1", corpusIds: ["ref-1", "ref-2", "ref-3", "ref-4", "ref-5"] }
    });
    expect(enqueued.map((job) => job.queueName)).toEqual([queueNames.llmAgentReview]);
    expect(recorderCalls).toContain(`started:${queueNames.llmPatterns}`);
    expect(recorderCalls).toContain(`completed:${queueNames.llmPatterns}`);

    await processors.get(queueNames.llmAgentReview)?.({
      data: {
        campaignId: "campaign-1",
        corpusIds: ["ref-1", "ref-2", "ref-3", "ref-4", "ref-5"],
        styleProfileId: "00000000-0000-4000-8000-000000000501"
      }
    });

    await processors.get(queueNames.llmScripts)?.({
      data: {
        campaignId: "campaign-1",
        productId: "00000000-0000-4000-8000-000000000101",
        styleProfileId: "00000000-0000-4000-8000-000000000501"
      }
    });
    await processors.get(queueNames.llmPersonas)?.({
      data: { campaignId: "campaign-1", productId: "00000000-0000-4000-8000-000000000101" }
    });
    await processors.get(queueNames.mediaImage)?.({
      data: {
        campaignId: "campaign-1",
        personaId: "00000000-0000-4000-8000-000000000701",
        productImageKey: "products/mock.png"
      }
    });
    expect(enqueued.map((job) => job.queueName)).toEqual([
      queueNames.llmAgentReview,
      queueNames.llmScripts,
      queueNames.llmPersonas,
      queueNames.mediaImage,
      queueNames.llmScenes
    ]);

    await processors.get(queueNames.mediaVideo)?.({
      data: { campaignId: "campaign-1", scenePlanId: "scene-1", provider: "higgsfield" }
    });
    await processors.get(queueNames.renderFinal)?.({
      data: { campaignId: "campaign-1", mediaJobId: "media-1", rawKey: "raw/video.mp4" }
    });

    expect(enqueued.map((job) => job.queueName)).toContain(queueNames.renderFinal);
    expect(enqueued.map((job) => job.queueName)).not.toContain(queueNames.publishSchedule);
    expect(enqueued.every((job) => job.jobId && !job.jobId.includes(":"))).toBe(true);
    await runtime.close();
  });
});
