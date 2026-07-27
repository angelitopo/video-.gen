import { Worker, type Job } from "bullmq";
import { buckets, buildObjectKey, putObject } from "@adforge/storage";
import {
  createPipelineJobId,
  createQueue,
  createRedisConnection,
  queueNames,
  type QueueName,
  type QueuePayloads
} from "@adforge/queue";
import { createNoopPipelineRecorder, type PipelineRecorder } from "./postgresRecorder.js";

type QueueClient<Name extends QueueName = QueueName> = {
  add(name: string, data: QueuePayloads[Name], options?: { jobId?: string }): Promise<unknown>;
  close(): Promise<void>;
};

type WorkerLike = {
  close(): Promise<void>;
  on(event: "completed" | "failed", listener: (...args: unknown[]) => void): WorkerLike;
};

type WorkerFactory = <Name extends QueueName>(
  name: Name,
  processor: (job: Job<QueuePayloads[Name]>) => Promise<unknown>
) => WorkerLike;

type QueueFactory = <Name extends QueueName>(name: Name) => QueueClient<Name>;

export type BullMqRuntime = {
  workers: WorkerLike[];
  close(): Promise<void>;
};

export type RuntimeFactories = {
  queueFactory?: QueueFactory;
  workerFactory?: WorkerFactory;
  recorder?: PipelineRecorder;
  videoGenerator?: typeof generateAndStoreVideo;
  log?: (event: Record<string, unknown>) => void;
};

const allQueues = Object.values(queueNames) as QueueName[];

type GeneratedVideoResponse = {
  provider: string;
  providerJobId: string;
  resultUrls?: { raw?: string };
  aigcLabel: true;
};

async function downloadGeneratedVideo(url: string): Promise<Buffer> {
  if (url.startsWith("mock://")) {
    return Buffer.from(`mock generated video placeholder for ${url}`);
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Generated video download failed with ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function generateAndStoreVideo(input: {
  campaignId: string;
  scenePlanId: string;
  provider: "higgsfield" | "seedance";
}) {
  const mediaServiceUrl = (process.env.MEDIA_SERVICE_URL ?? "http://media-service:8083").replace(/\/+$/, "");
  const durationSec = Number(process.env.SMOKE_VIDEO_DURATION_SEC ?? "8");
  const response = await fetch(`${mediaServiceUrl}/videos/generate-sync`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      plan: {
        totalDurationSec: durationSec,
        aspectRatio: "9:16",
        persona: {
          name: "Product demo presenter",
          ageRange: "25-34",
          vibe: "practical creator",
          setting: "bright desk setup",
          visualDescription: "casual creator demonstrating a compact product",
          angle: "shows the product clearly without personal outcome claims"
        },
        styleFlags: { handheldIphoneAesthetic: true, aigcLabeled: true },
        scenes: [{
          sceneNumber: 1,
          durationSec,
          cameraFrame: "medium close vertical handheld frame",
          action: "Show the product on a desk immediately, demonstrate the compact organization use case, end on a clean product view.",
          onScreenText: "AI ad demo",
          notesForModel: "No before-after claims, no real-person testimonial, keep a visible #AIGC disclosure."
        }]
      },
      product: {
        title: "Owner product",
        niche: "short form ecommerce",
        substantiatedClaims: []
      },
      seed: 8,
      pollIntervalMs: Number(process.env.MEDIA_POLL_INTERVAL_MS ?? "5000"),
      timeoutMs: Number(process.env.MEDIA_GENERATION_TIMEOUT_MS ?? "900000")
    })
  });
  const body = await response.json() as GeneratedVideoResponse & { error?: string; code?: string };
  if (!response.ok || !body.resultUrls?.raw) {
    throw new Error(body.error ?? body.code ?? `Media service returned ${response.status}`);
  }
  const assetKey = buildObjectKey(input.campaignId, "final", "ad.mp4");
  const video = await downloadGeneratedVideo(body.resultUrls.raw);
  await putObject({
    bucket: buckets.final,
    key: assetKey,
    body: video,
    contentType: "video/mp4"
  });
  return {
    assetKey,
    rawUrl: body.resultUrls.raw,
    provider: body.provider,
    providerJobId: body.providerJobId,
    durationSec
  };
}

export function createBullMqRuntime(factories: RuntimeFactories = {}): BullMqRuntime {
  const connection = factories.workerFactory || factories.queueFactory ? undefined : createRedisConnection();
  const queues = new Map<QueueName, QueueClient>();
  const log = factories.log ?? ((event) => console.log(JSON.stringify(event)));
  const recorder = factories.recorder ?? createNoopPipelineRecorder();
  const videoGenerator = factories.videoGenerator ?? generateAndStoreVideo;
  const queueFactory = factories.queueFactory ?? (<Name extends QueueName>(name: Name) => createQueue(name, connection) as QueueClient<Name>);
  const workerFactory = factories.workerFactory ?? (<Name extends QueueName>(
    name: Name,
    processor: (job: Job<QueuePayloads[Name]>) => Promise<unknown>
  ) => new Worker(name, processor, { connection: connection! }) as WorkerLike);

  function queue<Name extends QueueName>(name: Name): QueueClient<Name> {
    const existing = queues.get(name);
    if (existing) return existing as QueueClient<Name>;
    const created = queueFactory(name);
    queues.set(name, created as QueueClient);
    return created;
  }

  async function enqueue<Name extends QueueName>(name: Name, payload: QueuePayloads[Name]) {
    await queue(name).add(name, payload, {
      jobId: createPipelineJobId("campaignId" in payload ? payload.campaignId : payload.referenceVideoId, name)
    });
  }

  const processors: { [Name in QueueName]: (job: Job<QueuePayloads[Name]>) => Promise<unknown> } = {
    async [queueNames.ingestTranscribe](job) {
      return { transcriptKey: `${job.data.referenceVideoId}/transcript.json`, provider: job.data.provider };
    },
    async [queueNames.llmPatterns](job) {
      await enqueue(queueNames.llmAgentReview, {
        campaignId: job.data.campaignId,
        corpusIds: job.data.corpusIds,
        styleProfileId: "00000000-0000-4000-8000-000000000501"
      });
      return { styleProfileId: "00000000-0000-4000-8000-000000000501", corpusIds: job.data.corpusIds };
    },
    async [queueNames.llmAgentReview](job) {
      await enqueue(queueNames.llmScripts, {
        campaignId: job.data.campaignId,
        productId: "00000000-0000-4000-8000-000000000101",
        styleProfileId: job.data.styleProfileId
      });
      return {
        reviews: [
          {
            agentKey: "hook_psychology",
            label: "Hook Psychology",
            specialty: "Stops the scroll without fake personal claims",
            confidence: 0.86,
            verdict: "improve",
            summary: "Lead with a concrete product situation before the offer.",
            recommendations: ["Open with a visible use case in the first two seconds.", "Keep the hook framed as observation, not personal testimony."]
          },
          {
            agentKey: "offer_clarity",
            label: "Offer Clarity",
            specialty: "Clarifies buyer promise and proof",
            confidence: 0.82,
            verdict: "ready",
            summary: "The campaign has enough substantiated claim material for a clear ad.",
            recommendations: ["Use only owner-supplied evidence notes.", "Make the CTA specific to viewing the offer."]
          },
          {
            agentKey: "creative_pattern",
            label: "Creative Pattern",
            specialty: "Matches transcript patterns across creators",
            confidence: 0.8,
            verdict: "improve",
            summary: "The best route is practical demo pacing with concise overlays while avoiding weak bottom-video patterns.",
            recommendations: ["Use fast setup-problem-demo beats.", "Avoid copying any single creator voice.", "Reject slow intros, vague benefits, and unsupported hype from bottom performers."]
          },
          {
            agentKey: "compliance_guardian",
            label: "Compliance Guardian",
            specialty: "Keeps G1/G5 and AI disclosure enforced",
            confidence: 0.93,
            verdict: "ready",
            summary: "Proceed if generated scripts include AI ad disclosure and no unsupported results.",
            recommendations: ["Keep #ad and #AIGC in publication copy.", "Block first-person outcomes and before-after language."]
          },
          {
            agentKey: "conversion_editor",
            label: "Conversion Editor",
            specialty: "Tightens script for action",
            confidence: 0.78,
            verdict: "improve",
            summary: "Use one primary benefit and one low-friction action.",
            recommendations: ["Remove secondary ideas that do not support the CTA.", "End with a direct product-view action."]
          },
          {
            agentKey: "routing_synthesizer",
            label: "Routing Synthesizer",
            specialty: "Collapses specialist opinions into one route",
            confidence: 0.88,
            verdict: "ready",
            summary: "Recommended route: practical demo creative, compliance-first script, clear CTA.",
            recommendations: ["Generate scripts using practical demo pacing.", "Prioritize claim-backed clarity over hype."]
          }
        ],
        mistakePatterns: [
          {
            sourceRef: "bottom-video-cluster",
            mistake: "Slow setup before the product appears.",
            avoidanceRule: "Show the product or result context in the opening two seconds.",
            severity: "high",
            evidence: "Bottom references delay the concrete visual hook."
          },
          {
            sourceRef: "bottom-video-cluster",
            mistake: "Vague benefit language without substantiated evidence.",
            avoidanceRule: "Use only owner-supplied claims and evidence notes.",
            severity: "high",
            evidence: "Weak transcripts rely on generic promises instead of proof."
          },
          {
            sourceRef: "bottom-video-cluster",
            mistake: "Multiple competing ideas before the CTA.",
            avoidanceRule: "Keep one primary benefit, one demo path, and one action.",
            severity: "medium",
            evidence: "Low-performing scripts scatter attention across unrelated points."
          }
        ]
      };
    },
    async [queueNames.llmScripts](job) {
      await enqueue(queueNames.llmPersonas, {
        campaignId: job.data.campaignId,
        productId: job.data.productId
      });
      return { scriptId: "00000000-0000-4000-8000-000000000601", lintStatus: "passed" };
    },
    async [queueNames.llmPersonas](job) {
      await enqueue(queueNames.mediaImage, {
        campaignId: job.data.campaignId,
        personaId: "00000000-0000-4000-8000-000000000701",
        productImageKey: "products/mock.png"
      });
      return { personaId: "00000000-0000-4000-8000-000000000701" };
    },
    async [queueNames.llmScenes](job) {
      await enqueue(queueNames.mediaVideo, {
        campaignId: job.data.campaignId,
        scenePlanId: "00000000-0000-4000-8000-000000000801",
        provider: process.env.VIDEO_PROVIDER === "higgsfield" ? "higgsfield" : "seedance"
      });
      return { scenePlanId: "00000000-0000-4000-8000-000000000801" };
    },
    async [queueNames.mediaImage](job) {
      await enqueue(queueNames.llmScenes, {
        campaignId: job.data.campaignId,
        scriptId: "00000000-0000-4000-8000-000000000601",
        personaId: job.data.personaId
      });
      return { imageKey: `${job.data.campaignId}/personas/${job.data.personaId}.png` };
    },
    async [queueNames.mediaVideo](job) {
      const generated = await videoGenerator(job.data);
      await enqueue(queueNames.renderFinal, {
        campaignId: job.data.campaignId,
        mediaJobId: generated.providerJobId,
        rawKey: generated.assetKey
      });
      return generated;
    },
    async [queueNames.renderFinal](job) {
      return { assetKey: job.data.rawKey, readyForOwnerDownload: true };
    },
    async [queueNames.publishSchedule](job) {
      return { publicationDraftId: job.data.publicationDraftId, status: "scheduled" };
    }
  };

  const workers = allQueues.map((name) => {
    const processor = processors[name] as (job: Job<QueuePayloads[typeof name]>) => Promise<unknown>;
    const worker = workerFactory(name, async (job) => {
      await recorder.started(name, job.data);
      try {
        const result = await processor(job);
        await recorder.completed(name, job.data, result);
        return result;
      } catch (error) {
        const normalized = error instanceof Error ? error : new Error(String(error));
        await recorder.failed(name, job.data, normalized);
        throw normalized;
      }
    });
    worker.on("completed", (job) => log({ service: "pipeline-workers", queue: name, status: "completed", jobId: (job as Job).id }));
    worker.on("failed", (job, error) => log({
      service: "pipeline-workers",
      queue: name,
      status: "failed",
      jobId: (job as Job | undefined)?.id,
      error: error instanceof Error ? error.message : String(error)
    }));
    return worker;
  });

  return {
    workers,
    async close() {
      await Promise.all([...workers.map((worker) => worker.close()), ...Array.from(queues.values()).map((queueClient) => queueClient.close())]);
      if (connection) await connection.quit();
    }
  };
}
