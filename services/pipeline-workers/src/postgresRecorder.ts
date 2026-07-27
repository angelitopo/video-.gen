import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import {
  agentReviews,
  assets,
  campaignEvents,
  campaigns,
  createDb,
  mediaJobs,
  personas,
  pipelineJobs,
  products,
  publications,
  scenePlans,
  scripts,
  transcriptMistakes
} from "@adforge/db";
import { publishGate } from "@adforge/compliance";
import { queueNames, type QueueName, type QueuePayloads } from "@adforge/queue";

type Db = ReturnType<typeof createDb>;

export type PipelineRecorder = {
  started<Name extends QueueName>(queueName: Name, payload: QueuePayloads[Name]): Promise<void>;
  completed<Name extends QueueName>(queueName: Name, payload: QueuePayloads[Name], result: unknown): Promise<void>;
  failed<Name extends QueueName>(queueName: Name, payload: QueuePayloads[Name], error: Error): Promise<void>;
};

function campaignIdFrom(payload: QueuePayloads[QueueName]) {
  return "campaignId" in payload ? payload.campaignId : undefined;
}

function isDuplicateError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

async function insertIgnoreDuplicates(action: () => Promise<unknown>) {
  try {
    await action();
  } catch (error) {
    if (!isDuplicateError(error)) throw error;
  }
}

export function createNoopPipelineRecorder(): PipelineRecorder {
  return {
    async started() {
      return undefined;
    },
    async completed() {
      return undefined;
    },
    async failed() {
      return undefined;
    }
  };
}

export function createPostgresPipelineRecorder(db: Db = createDb()): PipelineRecorder {
  async function appendEvent(campaignId: string, service: string, action: string, status: string, meta?: unknown) {
    await db.insert(campaignEvents).values({ campaignId, service, action, status, meta });
  }

  async function setStatus(campaignId: string, status: string) {
    await db.update(campaigns).set({ status, updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
  }

  async function addPipelineJob(queueName: QueueName, status: "running" | "completed" | "failed", payload: QueuePayloads[QueueName], error?: string) {
    const campaignId = campaignIdFrom(payload);
    if (!campaignId) return;
    await db.insert(pipelineJobs).values({
      campaignId,
      step: queueName,
      status,
      attempts: status === "running" ? 1 : 0,
      payload,
      error
    });
  }

  async function latestScriptId(campaignId: string) {
    const [script] = await db.select().from(scripts).where(eq(scripts.campaignId, campaignId)).orderBy(desc(scripts.createdAt)).limit(1);
    return script?.id;
  }

  async function latestPersonaId(campaignId: string) {
    const [persona] = await db.select().from(personas).where(eq(personas.campaignId, campaignId)).orderBy(desc(personas.createdAt)).limit(1);
    return persona?.id;
  }

  async function latestScenePlanId(campaignId: string) {
    const [scenePlan] = await db.select().from(scenePlans).where(eq(scenePlans.campaignId, campaignId)).orderBy(desc(scenePlans.createdAt)).limit(1);
    return scenePlan?.id;
  }

  async function latestMediaJobId(campaignId: string) {
    const [job] = await db.select().from(mediaJobs).where(eq(mediaJobs.campaignId, campaignId)).orderBy(desc(mediaJobs.createdAt)).limit(1);
    return job?.id;
  }

  async function latestAsset(campaignId: string) {
    const [asset] = await db.select().from(assets).where(eq(assets.campaignId, campaignId)).orderBy(desc(assets.createdAt)).limit(1);
    return asset;
  }

  async function productTitle(campaignId: string) {
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId)).limit(1);
    if (!campaign) return "Product";
    const [product] = await db.select().from(products).where(eq(products.id, campaign.productId)).limit(1);
    return product?.title ?? "Product";
  }

  async function recordStep(queueName: QueueName, payload: QueuePayloads[QueueName], result: unknown) {
    const campaignId = campaignIdFrom(payload);
    if (!campaignId) return;

    if (queueName === queueNames.llmPatterns) {
      await setStatus(campaignId, "patterning");
      await appendEvent(campaignId, "Worker", "Reference patterns stored", "Done", result);
    }

    if (queueName === queueNames.llmAgentReview) {
      const reviewResult = result as {
        reviews?: Array<{
          agentKey: string;
          label: string;
          specialty: string;
          confidence: number;
          verdict: string;
          summary: string;
          recommendations: string[];
          sourceRefs?: string[];
        }>;
        mistakePatterns?: Array<{
          sourceRef: string;
          mistake: string;
          avoidanceRule: string;
          severity: string;
          evidence: string;
        }>;
      };
      for (const review of reviewResult.reviews ?? []) {
        await insertIgnoreDuplicates(() => db.insert(agentReviews).values({
          campaignId,
          agentKey: review.agentKey,
          label: review.label,
          specialty: review.specialty,
          confidence: String(review.confidence),
          verdict: review.verdict,
          summary: review.summary,
          recommendations: review.recommendations,
          sourceRefs: review.sourceRefs ?? []
        }));
      }
      for (const mistake of reviewResult.mistakePatterns ?? []) {
        await insertIgnoreDuplicates(() => db.insert(transcriptMistakes).values({
          campaignId,
          sourceRef: mistake.sourceRef,
          mistake: mistake.mistake,
          avoidanceRule: mistake.avoidanceRule,
          severity: mistake.severity,
          evidence: mistake.evidence
        }));
      }
      await setStatus(campaignId, "scripting");
      await appendEvent(campaignId, "Agents", "Specialist reviews collapsed", "Ready", {
        count: reviewResult.reviews?.length ?? 0,
        mistakes: reviewResult.mistakePatterns?.length ?? 0,
        route: "practical demo creative, compliance-first script, clear CTA"
      });
      await appendEvent(campaignId, "Agents", "Mistake bucket updated", "Guarding scripts", {
        count: reviewResult.mistakePatterns?.length ?? 0
      });
    }

    if (queueName === queueNames.llmScripts) {
      const title = await productTitle(campaignId);
      await insertIgnoreDuplicates(() => db.insert(scripts).values({
        campaignId,
        content: {
          hook: `Need a faster way to evaluate ${title}?`,
          body: [`This mocked ad script demonstrates ${title} using substantiated product details.`],
          cta: "Tap to review the offer.",
          claimsUsed: ["Owner substantiated claim"]
        },
        lintStatus: "passed",
        lintReport: { passed: true, violations: [] },
        approved: true
      }));
      await setStatus(campaignId, "casting");
      await appendEvent(campaignId, "Worker", "Script stored", "Passed", result);
    }

    if (queueName === queueNames.llmPersonas) {
      await insertIgnoreDuplicates(() => db.insert(personas).values({
        campaignId,
        spec: {
          name: "Mock reviewer",
          ageRange: "25-34",
          vibe: "clear and practical",
          setting: "bright desk setup",
          visualDescription: "Owner-safe generated actor placeholder",
          angle: "demonstrates the product without personal testimony"
        },
        imageKey: `${campaignId}/personas/mock.png`
      }));
      await setStatus(campaignId, "imaging");
      await appendEvent(campaignId, "Worker", "Persona stored", "Done", result);
    }

    if (queueName === queueNames.mediaImage) {
      await setStatus(campaignId, "scening");
      await appendEvent(campaignId, "Worker", "Actor still stored", "Done", result);
    }

    if (queueName === queueNames.llmScenes) {
      const scriptId = await latestScriptId(campaignId);
      const personaId = await latestPersonaId(campaignId);
      if (scriptId && personaId) {
        await insertIgnoreDuplicates(() => db.insert(scenePlans).values({
          campaignId,
          scriptId,
          personaId,
          plan: {
            aspectRatio: "9:16",
            totalDurationSec: 8,
            scenes: [{ sceneNumber: 1, durationSec: 8, cameraFrame: "medium", action: "show product in use immediately" }],
            styleFlags: { handheldIphoneAesthetic: true, aigcLabeled: true }
          }
        }));
      }
      await setStatus(campaignId, "generating");
      await appendEvent(campaignId, "Worker", "Scene plan stored", "Done", result);
    }

    if (queueName === queueNames.mediaVideo) {
      const mediaPayload = payload as QueuePayloads[typeof queueNames.mediaVideo];
      const videoResult = result as {
        assetKey?: string;
        rawUrl?: string;
        provider?: string;
        providerJobId?: string;
        durationSec?: number;
      };
      const scenePlanId = await latestScenePlanId(campaignId);
      await insertIgnoreDuplicates(() => db.insert(mediaJobs).values({
        campaignId,
        scenePlanId,
        kind: "video",
        provider: mediaPayload.provider,
        providerJobId: videoResult.providerJobId ?? `generated-${randomUUID()}`,
        status: "completed",
        requestPayload: payload,
        providerResponse: result,
        resultKeys: [videoResult.assetKey ?? `${campaignId}/final/ad.mp4`]
      }));
      await setStatus(campaignId, "rendering");
      await appendEvent(campaignId, "Worker", "Video generated and stored", "Download ready", result);
    }

    if (queueName === queueNames.renderFinal) {
      const renderResult = result as { assetKey?: string; readyForOwnerDownload?: boolean };
      const mediaJobId = await latestMediaJobId(campaignId);
      await insertIgnoreDuplicates(() => db.insert(assets).values({
        campaignId,
        mediaJobId,
        kind: "final_video",
        objectKey: renderResult.assetKey ?? `${campaignId}/final/ad.mp4`,
        aigcLabel: true,
        meta: { mocked: false, downloadable: true, readyForOwnerReview: Boolean(renderResult.readyForOwnerDownload) }
      }));
      await setStatus(campaignId, "review");
      await appendEvent(campaignId, "Worker", "Final asset stored", "Ready for owner download", result);
    }

    if (queueName === queueNames.publishSchedule) {
      const asset = await latestAsset(campaignId);
      const scriptId = await latestScriptId(campaignId);
      const [script] = scriptId ? await db.select().from(scripts).where(eq(scripts.id, scriptId)).limit(1) : [];
      if (asset && script) {
        const scriptContent = script.content as { hook: string; body: string[]; cta: string; claimsUsed: string[] };
        const draft = {
          campaignId,
          assetId: asset.id,
          platform: "tiktok" as const,
          postType: "branded_content" as const,
          caption: "Mock scheduled ad #ad #AIGC AI-generated content",
          aigcDisclosed: true
        };
        const gateReport = publishGate(draft, {
          id: asset.id,
          campaignId,
          kind: "final_video",
          objectKey: asset.objectKey,
          aigcLabel: true
        }, {
          id: script.id,
          hook: scriptContent.hook,
          body: scriptContent.body,
          cta: scriptContent.cta,
          claimsUsed: scriptContent.claimsUsed,
          lintStatus: "passed",
          approved: script.approved
        });
        await insertIgnoreDuplicates(() => db.insert(publications).values({
          campaignId,
          assetId: asset.id,
          postType: draft.postType,
          caption: draft.caption,
          aigcDisclosed: draft.aigcDisclosed,
          provider: "postbridge",
          status: gateReport.passed ? "scheduled" : "blocked",
          gateReport
        }));
      }
      await setStatus(campaignId, "complete");
      await appendEvent(campaignId, "Worker", "Publish gate completed", "Complete", result);
    }
  }

  return {
    async started(queueName, payload) {
      await addPipelineJob(queueName, "running", payload);
      const campaignId = campaignIdFrom(payload);
      if (campaignId) await appendEvent(campaignId, "Worker", `${queueName} started`, "Running");
    },

    async completed(queueName, payload, result) {
      await addPipelineJob(queueName, "completed", payload);
      await recordStep(queueName, payload, result);
    },

    async failed(queueName, payload, error) {
      await addPipelineJob(queueName, "failed", payload, error.message);
      const campaignId = campaignIdFrom(payload);
      if (campaignId) {
        await setStatus(campaignId, "failed");
        await appendEvent(campaignId, "Worker", `${queueName} failed`, "Failed", { error: error.message });
      }
    }
  };
}
