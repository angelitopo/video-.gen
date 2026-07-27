import { queueNames } from "@adforge/queue";
import { describe, expect, it } from "vitest";
import { createInMemoryPipelineJobStore } from "./jobStore.js";
import { runAvailableMockWorkers } from "./workerRunner.js";

describe("mock worker runner", () => {
  it("claims and completes available queued pipeline jobs", () => {
    const store = createInMemoryPipelineJobStore();
    store.enqueue({
      queueName: queueNames.llmPatterns,
      idempotencyKey: "patterns-1",
      payload: { campaignId: "campaign-1", corpusIds: ["corpus-1"] }
    });
    store.enqueue({
      queueName: queueNames.mediaVideo,
      idempotencyKey: "video-1",
      payload: { campaignId: "campaign-1", scenePlanId: "scene-1", provider: "higgsfield" }
    });

    const result = runAvailableMockWorkers(store);

    expect(result).toMatchObject({ completed: 2, failed: 0 });
    expect(store.list({ status: "completed" })).toHaveLength(2);
    expect(result.events.map((event) => event.queueName)).toEqual([
      queueNames.llmPatterns,
      queueNames.mediaVideo
    ]);
  });
});
