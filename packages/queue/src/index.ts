import { Queue, type JobsOptions } from "bullmq";
import { Redis } from "ioredis";

export const queueNames = {
  ingestTranscribe: "ingest.transcribe",
  llmPatterns: "llm.patterns",
  llmAgentReview: "llm.agent_review",
  llmScripts: "llm.scripts",
  llmPersonas: "llm.personas",
  llmScenes: "llm.scenes",
  mediaImage: "media.image",
  mediaVideo: "media.video",
  renderFinal: "render.final",
  publishSchedule: "publish.schedule"
} as const;

export type QueueName = typeof queueNames[keyof typeof queueNames];

export type QueuePayloads = {
  "ingest.transcribe": { referenceVideoId: string; audioKey: string; provider: "whisper" | "elevenlabs_scribe" };
  "llm.patterns": { campaignId: string; corpusIds: string[] };
  "llm.agent_review": { campaignId: string; corpusIds: string[]; styleProfileId: string };
  "llm.scripts": { campaignId: string; styleProfileId: string; productId: string };
  "llm.personas": { campaignId: string; productId: string };
  "llm.scenes": { campaignId: string; scriptId: string; personaId: string };
  "media.image": { campaignId: string; personaId: string; productImageKey: string };
  "media.video": { campaignId: string; scenePlanId: string; provider: "higgsfield" | "seedance" };
  "render.final": { campaignId: string; mediaJobId: string; rawKey: string };
  "publish.schedule": { campaignId: string; assetId: string; publicationDraftId: string };
};

export type QueuePayload<Name extends QueueName = QueueName> = QueuePayloads[Name];

export type QueuePayloadValidationResult = { ok: true } | { ok: false; reason: string };

type PayloadRule = {
  strings: string[];
  arrays?: string[];
  enums?: Record<string, readonly string[]>;
};

const payloadRules: { [Name in QueueName]: PayloadRule } = {
  "ingest.transcribe": {
    strings: ["referenceVideoId", "audioKey", "provider"],
    enums: { provider: ["whisper", "elevenlabs_scribe"] }
  },
  "llm.patterns": { strings: ["campaignId"], arrays: ["corpusIds"] },
  "llm.agent_review": { strings: ["campaignId", "styleProfileId"], arrays: ["corpusIds"] },
  "llm.scripts": { strings: ["campaignId", "styleProfileId", "productId"] },
  "llm.personas": { strings: ["campaignId", "productId"] },
  "llm.scenes": { strings: ["campaignId", "scriptId", "personaId"] },
  "media.image": { strings: ["campaignId", "personaId", "productImageKey"] },
  "media.video": {
    strings: ["campaignId", "scenePlanId", "provider"],
    enums: { provider: ["higgsfield", "seedance"] }
  },
  "render.final": { strings: ["campaignId", "mediaJobId", "rawKey"] },
  "publish.schedule": { strings: ["campaignId", "assetId", "publicationDraftId"] }
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateQueuePayload<Name extends QueueName>(
  name: Name,
  payload: unknown
): QueuePayloadValidationResult {
  if (!isRecord(payload)) {
    return { ok: false, reason: `${name} payload must be an object` };
  }

  const rule = payloadRules[name];
  for (const field of rule.strings) {
    if (typeof payload[field] !== "string" || payload[field].trim().length < 1) {
      return { ok: false, reason: `${name}.${field} must be a non-empty string` };
    }
  }

  for (const field of rule.arrays ?? []) {
    const value = payload[field];
    if (!Array.isArray(value) || value.length < 1) {
      return { ok: false, reason: `${name}.${field} must contain at least one item` };
    }
    if (value.some((item) => typeof item !== "string" || item.trim().length < 1)) {
      return { ok: false, reason: `${name}.${field} must contain only non-empty strings` };
    }
  }

  for (const [field, allowedValues] of Object.entries(rule.enums ?? {})) {
    if (!allowedValues.includes(String(payload[field]))) {
      return { ok: false, reason: `${name}.${field} must be one of: ${allowedValues.join(", ")}` };
    }
  }

  return { ok: true };
}

export function assertQueuePayload<Name extends QueueName>(
  name: Name,
  payload: unknown
): QueuePayloads[Name] {
  const result = validateQueuePayload(name, payload);
  if (!result.ok) {
    throw new Error(result.reason);
  }
  return payload as QueuePayloads[Name];
}

export const defaultJobOptions: JobsOptions = {
  attempts: 3,
  backoff: { type: "exponential", delay: 15_000 },
  removeOnComplete: 1000
};

export function createPipelineJobId(entityId: string, step: QueueName): string {
  const safeEntityId = entityId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeStep = step.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${safeEntityId}__${safeStep}`;
}

export function createRedisConnection(redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379") {
  return new Redis(redisUrl, { maxRetriesPerRequest: null });
}

export function createQueue<Name extends QueueName>(
  name: Name,
  connection = createRedisConnection()
): Queue<QueuePayloads[Name]> {
  return new Queue<QueuePayloads[Name]>(name, { connection, defaultJobOptions });
}
