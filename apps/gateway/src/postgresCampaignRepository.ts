import { and, desc, eq } from "drizzle-orm";
import {
  agentReviews,
  assets,
  campaignEvents,
  campaigns,
  createDb,
  products,
  publications,
  scripts,
  transcriptMistakes,
  users
} from "@adforge/db";
import {
  AssetSchema,
  AgentReviewSchema,
  CampaignDetailSchema,
  CampaignEventSchema,
  CampaignSummarySchema,
  TranscriptMistakeSchema,
  ProductSchema,
  type Asset,
  type AgentReview,
  type CampaignDetail,
  type CampaignEvent,
  type CampaignStage,
  type CampaignStatus,
  type CampaignSummary,
  type CreateCampaignRequest,
  type Product,
  type TranscriptMistake
} from "@adforge/shared-types";
import type { CampaignRepository } from "./campaignRepository.js";

type Db = ReturnType<typeof createDb>;

function iso(value: Date | string | null | undefined) {
  return value instanceof Date ? value.toISOString() : value ?? new Date(0).toISOString();
}

function numberOrUndefined(value: unknown) {
  if (value === null || value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function stagesFor(status: CampaignStatus): CampaignStage[] {
  const order: Array<{ id: string; label: string; status: CampaignStage["status"]; detail: string }> = [
    { id: "research", label: "Research", status: "waiting", detail: "Collect product and reference signal" },
    { id: "agents", label: "Agents", status: "waiting", detail: "Specialists review transcript patterns" },
    { id: "scripts", label: "Scripts", status: "waiting", detail: "Generate and lint scripts" },
    { id: "media", label: "Media", status: "waiting", detail: "Create actor image and video" },
    { id: "render", label: "Render", status: "waiting", detail: "Assemble final creative" },
    { id: "publish", label: "Publish", status: "waiting", detail: "Run disclosure gate and schedule" }
  ];
  const activeByStatus: Record<CampaignStatus, string> = {
    draft: "research",
    ingesting: "research",
    patterning: "research",
    reviewing: "agents",
    scripting: "scripts",
    casting: "media",
    imaging: "media",
    scening: "media",
    generating: "media",
    rendering: "render",
    review: "publish",
    publishing: "publish",
    complete: "publish",
    failed: "publish"
  };
  const active = activeByStatus[status];
  const activeIndex = order.findIndex((stage) => stage.id === active);
  return order.map((stage, index) => ({
    ...stage,
    status: status === "complete" || index < activeIndex ? "done" : stage.id === active ? "active" : "waiting"
  }));
}

function productFromRow(row: typeof products.$inferSelect): Product {
  return ProductSchema.parse({
    id: row.id,
    externalId: row.externalId ?? undefined,
    title: row.title,
    niche: row.niche,
    country: row.country,
    imageKey: row.imageKey ?? undefined,
    substantiatedClaims: row.substantiatedClaims,
    fundamentals: row.fundamentals ?? undefined,
    score: numberOrUndefined(row.score)
  });
}

function eventFromRow(row: typeof campaignEvents.$inferSelect): CampaignEvent {
  return CampaignEventSchema.parse({
    id: row.id,
    service: row.service,
    action: row.action,
    status: row.status,
    createdAt: iso(row.createdAt)
  });
}

function assetFromRow(row: typeof assets.$inferSelect): Asset {
  return AssetSchema.parse({
    id: row.id,
    campaignId: row.campaignId,
    kind: row.kind,
    objectKey: row.objectKey,
    aigcLabel: row.aigcLabel,
    meta: row.meta ?? undefined
  });
}

function agentReviewFromRow(row: typeof agentReviews.$inferSelect): AgentReview {
  return AgentReviewSchema.parse({
    id: row.id,
    campaignId: row.campaignId,
    agentKey: row.agentKey,
    label: row.label,
    specialty: row.specialty,
    confidence: numberOrUndefined(row.confidence) ?? 0,
    verdict: row.verdict,
    summary: row.summary,
    recommendations: row.recommendations,
    sourceRefs: row.sourceRefs,
    createdAt: iso(row.createdAt)
  });
}

function mistakeFromRow(row: typeof transcriptMistakes.$inferSelect): TranscriptMistake {
  return TranscriptMistakeSchema.parse({
    id: row.id,
    campaignId: row.campaignId,
    sourceRef: row.sourceRef,
    mistake: row.mistake,
    avoidanceRule: row.avoidanceRule,
    severity: row.severity,
    evidence: row.evidence,
    createdAt: iso(row.createdAt)
  });
}

export function createPostgresCampaignRepository(db: Db = createDb(), params: {
  ownerEmail?: string;
  ownerPasswordHash?: string;
} = {}): CampaignRepository {
  async function ensureOwnerUser() {
    const ownerEmail = params.ownerEmail ?? process.env.OWNER_EMAIL ?? "owner@adforge.local";
    const ownerPasswordHash = params.ownerPasswordHash ?? process.env.OWNER_PASSWORD_HASH ?? "external-auth-not-configured";
    const existing = await db.select().from(users).where(eq(users.email, ownerEmail)).limit(1);
    if (existing[0]) return existing[0];
    const [created] = await db.insert(users).values({
      email: ownerEmail,
      passwordHash: ownerPasswordHash,
      role: "owner"
    }).returning();
    if (!created) throw new Error("Failed to create owner user");
    return created;
  }

  async function appendEvent(campaignId: string, service: string, action: string, status: string) {
    const [event] = await db.insert(campaignEvents).values({
      campaignId,
      service,
      action,
      status
    }).returning();
    if (!event) throw new Error("Failed to append campaign event");
    return eventFromRow(event);
  }

  async function detailFromCampaign(row: typeof campaigns.$inferSelect): Promise<CampaignDetail> {
    const [product] = await db.select().from(products).where(eq(products.id, row.productId)).limit(1);
    const eventRows = await db
      .select()
      .from(campaignEvents)
      .where(eq(campaignEvents.campaignId, row.id))
      .orderBy(desc(campaignEvents.createdAt));
    const scriptRows = await db.select().from(scripts).where(eq(scripts.campaignId, row.id));
    const assetRows = await db.select().from(assets).where(eq(assets.campaignId, row.id));
    const agentReviewRows = await db
      .select()
      .from(agentReviews)
      .where(eq(agentReviews.campaignId, row.id))
      .orderBy(desc(agentReviews.createdAt));
    const mistakeRows = await db
      .select()
      .from(transcriptMistakes)
      .where(eq(transcriptMistakes.campaignId, row.id))
      .orderBy(desc(transcriptMistakes.createdAt));
    const publicationRows = await db.select().from(publications).where(eq(publications.campaignId, row.id));
    const config = row.config && typeof row.config === "object" ? row.config as Record<string, unknown> : {};

    return CampaignDetailSchema.parse({
      id: row.id,
      productId: row.productId,
      productTitle: product?.title ?? "Unknown product",
      status: row.status,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
      spend: {
        tokens: numberOrUndefined(config.tokens) ?? 0,
        providerCredits: numberOrUndefined(config.providerCredits) ?? 0
      },
      stages: stagesFor(row.status as CampaignStatus),
      events: eventRows.map(eventFromRow),
      scripts: scriptRows.map((script) => {
        const content = script.content as { hook?: string; body?: string[]; cta?: string; claimsUsed?: string[] };
        return {
          id: script.id,
          hook: content.hook ?? "",
          body: content.body ?? [],
          cta: content.cta ?? "",
          claimsUsed: content.claimsUsed ?? [],
          lintStatus: script.lintStatus,
          approved: script.approved
        };
      }),
      assets: assetRows.map(assetFromRow),
      agentReviews: agentReviewRows.map(agentReviewFromRow),
      mistakePatterns: mistakeRows.map(mistakeFromRow),
      publications: publicationRows.map((publication) => ({
        id: publication.id,
        campaignId: publication.campaignId,
        assetId: publication.assetId,
        platform: "tiktok",
        postType: publication.postType,
        caption: publication.caption,
        aigcDisclosed: publication.aigcDisclosed,
        scheduledAt: publication.scheduledAt ? publication.scheduledAt.toISOString() : undefined,
        status: publication.status,
        gateReport: publication.gateReport ?? undefined
      }))
    });
  }

  return {
    async listProducts() {
      const rows = await db.select().from(products).orderBy(desc(products.createdAt));
      return rows.map(productFromRow);
    },

    async createCampaign(input: CreateCampaignRequest) {
      const owner = await ensureOwnerUser();
      const [product] = await db.insert(products).values({
        externalId: input.product.externalId,
        title: input.product.title,
        niche: input.product.niche,
        country: input.product.country,
        imageKey: input.product.imageKey,
        substantiatedClaims: input.product.substantiatedClaims,
        fundamentals: input.product.fundamentals,
        score: input.product.score?.toString()
      }).returning();
      if (!product) throw new Error("Failed to create product");
      const [campaign] = await db.insert(campaigns).values({
        userId: owner.id,
        productId: product.id,
        status: "draft",
        config: {
          ...input.config,
          corpus: input.corpus,
          tokens: 0,
          providerCredits: 0
        }
      }).returning();
      if (!campaign) throw new Error("Failed to create campaign");
      await appendEvent(campaign.id, "Gateway", "Campaign created", "Ready");
      await appendEvent(campaign.id, "Pipeline", "Draft saved", "Waiting");
      return detailFromCampaign(campaign);
    },

    async launchCampaign(id: string) {
      const [updated] = await db.update(campaigns)
        .set({ status: "ingesting", updatedAt: new Date() })
        .where(and(eq(campaigns.id, id), eq(campaigns.status, "draft")))
        .returning();
      const [existing] = updated ? [updated] : await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
      if (!existing) return undefined;
      await appendEvent(id, "Pipeline", "Launch requested", "Queued");
      return detailFromCampaign(existing);
    },

    async listCampaigns() {
      const rows = await db.select().from(campaigns).orderBy(desc(campaigns.updatedAt));
      const details = await Promise.all(rows.map(detailFromCampaign));
      return details.map((detail): CampaignSummary => CampaignSummarySchema.parse(detail));
    },

    async getCampaign(id: string) {
      const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
      return campaign ? detailFromCampaign(campaign) : undefined;
    },

    async listEvents(id: string) {
      const rows = await db
        .select()
        .from(campaignEvents)
        .where(eq(campaignEvents.campaignId, id))
        .orderBy(desc(campaignEvents.createdAt));
      return rows.map(eventFromRow);
    }
  };
}
