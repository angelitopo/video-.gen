import { z } from "zod";

export const ProductFundamentalsSchema = z.object({
  revenue30d: z.number().nonnegative().default(0),
  sales30d: z.number().nonnegative().default(0),
  rating: z.number().min(0).max(5).optional(),
  reviewsCount: z.number().int().nonnegative().default(0),
  growth30d: z.number().optional(),
  shopRating: z.number().min(0).max(5).optional(),
  shopPerformance: z.number().min(0).max(100).optional()
});
export type ProductFundamentals = z.infer<typeof ProductFundamentalsSchema>;

export const SubstantiatedClaimSchema = z.object({
  claim: z.string().min(1),
  evidenceNote: z.string().min(1)
});
export type SubstantiatedClaim = z.infer<typeof SubstantiatedClaimSchema>;

export const ProductSchema = z.object({
  id: z.string().uuid().optional(),
  externalId: z.string().optional(),
  title: z.string().min(1),
  niche: z.string().min(1),
  country: z.string().default("US"),
  imageKey: z.string().optional(),
  substantiatedClaims: z.array(SubstantiatedClaimSchema).default([]),
  fundamentals: ProductFundamentalsSchema.optional(),
  score: z.number().optional()
});
export type Product = z.infer<typeof ProductSchema>;

export const StylePatternProfileSchema = z.object({
  niche: z.string(),
  hookArchetypes: z.array(z.object({
    name: z.string(),
    template: z.string(),
    whenToUse: z.string()
  })),
  pacing: z.object({
    avgWordsPerSecond: z.number(),
    sentenceLength: z.string(),
    cutFrequency: z.string()
  }),
  ctaFormats: z.array(z.string()),
  toneMarkers: z.array(z.string()),
  structureBeats: z.array(z.string())
});
export type StylePatternProfile = z.infer<typeof StylePatternProfileSchema>;

export const ScriptSchema = z.object({
  id: z.string(),
  hook: z.string(),
  body: z.array(z.string()),
  cta: z.string(),
  claimsUsed: z.array(z.string())
});
export type Script = z.infer<typeof ScriptSchema>;

export const PersonaSpecSchema = z.object({
  name: z.string(),
  ageRange: z.string(),
  vibe: z.string(),
  setting: z.string(),
  visualDescription: z.string(),
  angle: z.string()
});
export type PersonaSpec = z.infer<typeof PersonaSpecSchema>;

export const SceneSchema = z.object({
  sceneNumber: z.number().int(),
  durationSec: z.number(),
  cameraFrame: z.string(),
  action: z.string(),
  onScreenText: z.string().optional(),
  voiceoverLine: z.string().optional(),
  notesForModel: z.string().optional()
});
export type Scene = z.infer<typeof SceneSchema>;

export const ScenePlanSchema = z.object({
  totalDurationSec: z.number().max(30),
  aspectRatio: z.literal("9:16"),
  scenes: z.array(SceneSchema).min(1).max(8),
  persona: PersonaSpecSchema,
  styleFlags: z.object({
    handheldIphoneAesthetic: z.boolean(),
    aigcLabeled: z.literal(true)
  })
});
export type ScenePlan = z.infer<typeof ScenePlanSchema>;

export const LintViolationSchema = z.object({
  rule: z.enum(["G1", "G5"]),
  pattern: z.string()
});
export type LintViolation = z.infer<typeof LintViolationSchema>;

export const LintReportSchema = z.object({
  passed: z.boolean(),
  violations: z.array(LintViolationSchema)
});
export type LintReport = z.infer<typeof LintReportSchema>;

export const AssetSchema = z.object({
  id: z.string().uuid().optional(),
  campaignId: z.string().uuid(),
  kind: z.enum(["raw_video", "final_video", "actor_image", "voiceover"]),
  objectKey: z.string(),
  aigcLabel: z.literal(true),
  meta: z.record(z.unknown()).optional()
});
export type Asset = z.infer<typeof AssetSchema>;

export const PublicationDraftSchema = z.object({
  id: z.string().uuid().optional(),
  campaignId: z.string().uuid(),
  assetId: z.string().uuid(),
  platform: z.literal("tiktok").default("tiktok"),
  postType: z.enum(["branded_content", "spark_ad"]),
  caption: z.string().min(1),
  aigcDisclosed: z.boolean(),
  scheduledAt: z.string().datetime().optional()
});
export type PublicationDraft = z.infer<typeof PublicationDraftSchema>;

export const GateResultSchema = z.object({
  passed: z.boolean(),
  errors: z.array(z.string())
});
export type GateResult = z.infer<typeof GateResultSchema>;

export const AgentReviewSchema = z.object({
  id: z.string(),
  campaignId: z.string().uuid(),
  agentKey: z.enum([
    "hook_psychology",
    "offer_clarity",
    "creative_pattern",
    "compliance_guardian",
    "conversion_editor",
    "routing_synthesizer"
  ]),
  label: z.string(),
  specialty: z.string(),
  confidence: z.number().min(0).max(1),
  verdict: z.enum(["improve", "ready", "blocked"]),
  summary: z.string(),
  recommendations: z.array(z.string()),
  sourceRefs: z.array(z.string()).default([]),
  createdAt: z.string()
});
export type AgentReview = z.infer<typeof AgentReviewSchema>;

export const TranscriptMistakeSchema = z.object({
  id: z.string(),
  campaignId: z.string().uuid(),
  sourceRef: z.string(),
  mistake: z.string(),
  avoidanceRule: z.string(),
  severity: z.enum(["low", "medium", "high"]),
  evidence: z.string(),
  createdAt: z.string()
});
export type TranscriptMistake = z.infer<typeof TranscriptMistakeSchema>;

export const ProviderCredentialSchema = z.object({
  id: z.string(),
  label: z.string(),
  envVars: z.array(z.string().min(1)),
  requiredFor: z.array(z.string().min(1)),
  docsUrl: z.string().url().optional(),
  status: z.enum(["configured", "missing"]),
  notes: z.string()
});
export type ProviderCredential = z.infer<typeof ProviderCredentialSchema>;

export const ProviderCredentialGroupSchema = z.object({
  id: z.string(),
  label: z.string(),
  credentials: z.array(ProviderCredentialSchema)
});
export type ProviderCredentialGroup = z.infer<typeof ProviderCredentialGroupSchema>;

export const CampaignStatusSchema = z.enum([
  "draft",
  "ingesting",
  "patterning",
  "reviewing",
  "scripting",
  "casting",
  "imaging",
  "scening",
  "generating",
  "rendering",
  "review",
  "publishing",
  "complete",
  "failed"
]);
export type CampaignStatus = z.infer<typeof CampaignStatusSchema>;

export const PipelineStageStatusSchema = z.enum(["ready", "active", "waiting", "blocked", "done"]);
export type PipelineStageStatus = z.infer<typeof PipelineStageStatusSchema>;

export const CampaignStageSchema = z.object({
  id: z.string(),
  label: z.string(),
  status: PipelineStageStatusSchema,
  detail: z.string()
});
export type CampaignStage = z.infer<typeof CampaignStageSchema>;

export const CampaignEventSchema = z.object({
  id: z.string(),
  service: z.string(),
  action: z.string(),
  status: z.string(),
  createdAt: z.string()
});
export type CampaignEvent = z.infer<typeof CampaignEventSchema>;

export const CampaignSummarySchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  productTitle: z.string(),
  status: CampaignStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
  spend: z.object({
    tokens: z.number().nonnegative(),
    providerCredits: z.number().nonnegative()
  }).default({ tokens: 0, providerCredits: 0 })
});
export type CampaignSummary = z.infer<typeof CampaignSummarySchema>;

export const CampaignDetailSchema = CampaignSummarySchema.extend({
  stages: z.array(CampaignStageSchema),
  events: z.array(CampaignEventSchema),
  scripts: z.array(ScriptSchema.extend({
    lintStatus: z.enum(["passed", "rejected"]),
    approved: z.boolean()
  })),
  assets: z.array(AssetSchema),
  agentReviews: z.array(AgentReviewSchema).default([]),
  mistakePatterns: z.array(TranscriptMistakeSchema).default([]),
  publications: z.array(PublicationDraftSchema.extend({
    status: z.enum(["pending", "scheduled", "posted", "failed", "blocked"]).default("pending"),
    gateReport: GateResultSchema.optional()
  }))
});
export type CampaignDetail = z.infer<typeof CampaignDetailSchema>;

export const CreateCampaignRequestSchema = z.object({
  product: ProductSchema.omit({ id: true }).extend({
    substantiatedClaims: z.array(SubstantiatedClaimSchema).min(1)
  }),
  corpus: z.array(z.object({
    sourceUrl: z.string().url(),
    creatorRef: z.string().min(1)
  })).min(5),
  config: z.object({
    videoProvider: z.enum(["higgsfield", "seedance"]).default("higgsfield"),
    imageProvider: z.enum(["higgsfield_soul", "fal_flux"]).default("higgsfield_soul"),
    sttProvider: z.enum(["whisper", "elevenlabs_scribe"]).default("whisper")
  }).default({})
});
export type CreateCampaignRequest = z.infer<typeof CreateCampaignRequestSchema>;

export const LaunchCampaignRequestSchema = z.object({
  launchMode: z.enum(["draft_only", "run_mock_pipeline", "queue_live_pipeline"]).default("run_mock_pipeline"),
  corpusIds: z.array(z.string().min(1)).default([]),
  providers: z.object({
    videoProvider: z.enum(["higgsfield", "seedance"]).default("higgsfield"),
    imageProvider: z.enum(["higgsfield_soul", "fal_flux"]).default("higgsfield_soul"),
    sttProvider: z.enum(["whisper", "elevenlabs_scribe"]).default("whisper")
  }).default({})
});
export type LaunchCampaignRequest = z.infer<typeof LaunchCampaignRequestSchema>;
