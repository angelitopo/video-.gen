import { index, integer, jsonb, numeric, pgTable, text, timestamp, uuid, boolean } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("operator"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const products = pgTable("products", {
  id: uuid("id").defaultRandom().primaryKey(),
  externalId: text("external_id"),
  title: text("title").notNull(),
  niche: text("niche").notNull(),
  country: text("country").notNull().default("US"),
  imageKey: text("image_key"),
  substantiatedClaims: jsonb("substantiated_claims").notNull().default([]),
  fundamentals: jsonb("fundamentals"),
  score: numeric("score"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const referenceVideos = pgTable("reference_videos", {
  id: uuid("id").defaultRandom().primaryKey(),
  niche: text("niche").notNull(),
  sourceUrl: text("source_url").notNull(),
  creatorRef: text("creator_ref").notNull(),
  audioKey: text("audio_key"),
  transcript: text("transcript"),
  transcriptProvider: text("transcript_provider"),
  metrics: jsonb("metrics"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const styleProfiles = pgTable("style_profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  niche: text("niche").notNull(),
  corpusIds: uuid("corpus_ids").array().notNull(),
  distinctCreators: integer("distinct_creators").notNull(),
  profile: jsonb("profile").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const campaigns = pgTable("campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id),
  productId: uuid("product_id").notNull().references(() => products.id),
  styleProfileId: uuid("style_profile_id").references(() => styleProfiles.id),
  status: text("status").notNull().default("draft"),
  config: jsonb("config").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

export const scripts = pgTable("scripts", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  personaId: uuid("persona_id"),
  content: jsonb("content").notNull(),
  lintStatus: text("lint_status").notNull(),
  lintReport: jsonb("lint_report"),
  approved: boolean("approved").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const personas = pgTable("personas", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  spec: jsonb("spec").notNull(),
  imageKey: text("image_key"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const scenePlans = pgTable("scene_plans", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  scriptId: uuid("script_id").notNull().references(() => scripts.id),
  personaId: uuid("persona_id").notNull().references(() => personas.id),
  plan: jsonb("plan").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const mediaJobs = pgTable("media_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  scenePlanId: uuid("scene_plan_id").references(() => scenePlans.id),
  kind: text("kind").notNull(),
  provider: text("provider").notNull(),
  providerJobId: text("provider_job_id"),
  status: text("status").notNull().default("queued"),
  requestPayload: jsonb("request_payload").notNull(),
  providerResponse: jsonb("provider_response"),
  resultKeys: jsonb("result_keys"),
  error: text("error"),
  attempts: integer("attempts").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  providerJobIdIdx: index("media_jobs_provider_job_id_idx").on(table.providerJobId)
}));

export const assets = pgTable("assets", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  mediaJobId: uuid("media_job_id").references(() => mediaJobs.id),
  kind: text("kind").notNull(),
  objectKey: text("object_key").notNull(),
  aigcLabel: boolean("aigc_label").notNull().default(true),
  meta: jsonb("meta"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const agentReviews = pgTable("agent_reviews", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  agentKey: text("agent_key").notNull(),
  label: text("label").notNull(),
  specialty: text("specialty").notNull(),
  confidence: numeric("confidence").notNull(),
  verdict: text("verdict").notNull(),
  summary: text("summary").notNull(),
  recommendations: jsonb("recommendations").notNull().default([]),
  sourceRefs: jsonb("source_refs").notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  campaignAgentIdx: index("agent_reviews_campaign_agent_idx").on(table.campaignId, table.agentKey)
}));

export const transcriptMistakes = pgTable("transcript_mistakes", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  sourceRef: text("source_ref").notNull(),
  mistake: text("mistake").notNull(),
  avoidanceRule: text("avoidance_rule").notNull(),
  severity: text("severity").notNull(),
  evidence: text("evidence").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  campaignSeverityIdx: index("transcript_mistakes_campaign_severity_idx").on(table.campaignId, table.severity)
}));

export const publications = pgTable("publications", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id),
  assetId: uuid("asset_id").notNull().references(() => assets.id),
  platform: text("platform").notNull().default("tiktok"),
  postType: text("post_type").notNull(),
  caption: text("caption").notNull(),
  aigcDisclosed: boolean("aigc_disclosed").notNull(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  provider: text("provider").notNull().default("postbridge"),
  providerRef: text("provider_ref"),
  status: text("status").notNull().default("pending"),
  gateReport: jsonb("gate_report"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const pipelineJobs = pgTable("pipeline_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  step: text("step").notNull(),
  status: text("status").notNull().default("queued"),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(3),
  payload: jsonb("payload"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  campaignStepIdx: index("pipeline_jobs_campaign_step_idx").on(table.campaignId, table.step)
}));

export const campaignEvents = pgTable("campaign_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  service: text("service").notNull(),
  action: text("action").notNull(),
  status: text("status").notNull(),
  meta: jsonb("meta"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
}, (table) => ({
  campaignCreatedIdx: index("campaign_events_campaign_created_idx").on(table.campaignId, table.createdAt)
}));
