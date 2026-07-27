import { queueNames } from "@adforge/queue";
import type { PipelineJobStore } from "./jobStore.js";

const orderedQueues = [
  queueNames.llmPatterns,
  queueNames.llmAgentReview,
  queueNames.llmScripts,
  queueNames.llmPersonas,
  queueNames.mediaImage,
  queueNames.llmScenes,
  queueNames.mediaVideo,
  queueNames.renderFinal,
  queueNames.publishSchedule
] as const;

export type WorkerRunResult = {
  completed: number;
  failed: number;
  events: Array<{ queueName: string; status: "completed" | "failed"; jobId: string }>;
};

export function runAvailableMockWorkers(store: PipelineJobStore): WorkerRunResult {
  const events: WorkerRunResult["events"] = [];
  let completed = 0;
  let failed = 0;

  for (const queueName of orderedQueues) {
    let job = store.claimNext(queueName);
    while (job) {
      try {
        store.complete(job.id, { mocked: true, queueName });
        completed += 1;
        events.push({ queueName, status: "completed", jobId: job.id });
      } catch (error) {
        store.fail(job.id, error instanceof Error ? error : String(error));
        failed += 1;
        events.push({ queueName, status: "failed", jobId: job.id });
      }
      job = store.claimNext(queueName);
    }
  }

  return { completed, failed, events };
}
