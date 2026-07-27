import {
  CampaignDetailSchema,
  CampaignSummarySchema,
  CreateCampaignRequestSchema,
  ProductSchema,
  type CampaignDetail,
  type CampaignEvent,
  type CampaignStage,
  type CampaignSummary,
  type CreateCampaignRequest,
  type Product
} from "@adforge/shared-types";

export type CampaignRepository = {
  listProducts(): Promise<Product[]>;
  createCampaign(input: CreateCampaignRequest): Promise<CampaignDetail>;
  launchCampaign?(id: string): Promise<CampaignDetail | undefined>;
  listCampaigns(): Promise<CampaignSummary[]>;
  getCampaign(id: string): Promise<CampaignDetail | undefined>;
  listEvents(id: string): Promise<CampaignEvent[]>;
};

const demoProductId = "00000000-0000-4000-8000-000000000101";
const demoCampaignId = "00000000-0000-4000-8000-000000000201";

function nowIso() {
  return new Date().toISOString();
}

function idFor(prefix: string, count: number) {
  return `00000000-0000-4000-8000-${String(count).padStart(12, "0")}`.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

function defaultStages(status: CampaignDetail["status"]): CampaignStage[] {
  const active = status === "review" ? "render" : status === "reviewing" ? "agents" : "research";
  return [
    { id: "research", label: "Research", status: "done", detail: "Product and references ready" },
    { id: "agents", label: "Agents", status: "done", detail: "Specialists collapsed transcript signal" },
    { id: "scripts", label: "Scripts", status: "done", detail: "Scripts checked" },
    { id: "media", label: "Media", status: "active", detail: "Assets waiting for provider keys" },
    { id: "render", label: "Render", status: active === "render" ? "active" : "waiting", detail: "Final video next" },
    { id: "publish", label: "Publish", status: "waiting", detail: "Gate before schedule" }
  ];
}

function summaryFrom(detail: CampaignDetail): CampaignSummary {
  return CampaignSummarySchema.parse({
    id: detail.id,
    productId: detail.productId,
    productTitle: detail.productTitle,
    status: detail.status,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
    spend: detail.spend
  });
}

function createDemoCampaign(): CampaignDetail {
  const timestamp = nowIso();
  return CampaignDetailSchema.parse({
    id: demoCampaignId,
    productId: demoProductId,
    productTitle: "Foldable Desk Stand",
    status: "review",
    createdAt: timestamp,
    updatedAt: timestamp,
    spend: { tokens: 0, providerCredits: 0 },
    stages: defaultStages("review"),
    events: [
      { id: "evt-1", service: "Gateway", action: "Campaign loaded", status: "Ready", createdAt: timestamp },
      { id: "evt-2", service: "Media", action: "Provider keys needed", status: "Needs key", createdAt: timestamp },
      { id: "evt-3", service: "Publish", action: "Gate is ready", status: "Gated", createdAt: timestamp }
    ],
    scripts: [{
      id: "script-1",
      hook: "Need a cleaner desk setup?",
      body: ["This disclosed AI ad shows the stand holding daily desk items."],
      cta: "Tap to view the offer.",
      claimsUsed: ["Supports daily desk items"],
      lintStatus: "passed",
      approved: true
    }],
    assets: [{
      id: "00000000-0000-4000-8000-000000000301",
      campaignId: demoCampaignId,
      kind: "final_video",
      objectKey: "final/demo.mp4",
      aigcLabel: true
    }],
    agentReviews: [{
      id: "agent-review-1",
      campaignId: demoCampaignId,
      agentKey: "routing_synthesizer",
      label: "Routing Synthesizer",
      specialty: "Collapses specialist opinions into one route",
      confidence: 0.88,
      verdict: "ready",
      summary: "Recommended route: practical demo creative, compliance-first script, clear CTA.",
      recommendations: ["Generate scripts using practical demo pacing.", "Prioritize claim-backed clarity over hype."],
      sourceRefs: ["demo-corpus"],
      createdAt: timestamp
    }],
    mistakePatterns: [{
      id: "mistake-1",
      campaignId: demoCampaignId,
      sourceRef: "bottom-video-cluster",
      mistake: "Slow setup before the product appears.",
      avoidanceRule: "Show the product or result context in the opening two seconds.",
      severity: "high",
      evidence: "Bottom references delay the concrete visual hook.",
      createdAt: timestamp
    }],
    publications: [{
      id: "00000000-0000-4000-8000-000000000401",
      campaignId: demoCampaignId,
      assetId: "00000000-0000-4000-8000-000000000301",
      platform: "tiktok",
      postType: "branded_content",
      caption: "Desk setup demo #ad #AIGC AI-generated content",
      aigcDisclosed: true,
      status: "pending",
      gateReport: { passed: true, errors: [] }
    }]
  });
}

export function createInMemoryCampaignRepository(): CampaignRepository {
  const products = new Map<string, Product>();
  const campaigns = new Map<string, CampaignDetail>();
  const demoProduct = ProductSchema.parse({
    id: demoProductId,
    title: "Foldable Desk Stand",
    niche: "workspace",
    country: "US",
    substantiatedClaims: [{ claim: "Supports daily desk items", evidenceNote: "Product listing and image show the stand holding desk accessories." }],
    fundamentals: { revenue30d: 18000, sales30d: 420, reviewsCount: 132, rating: 4.6 },
    score: 0.78
  });
  products.set(demoProduct.id!, demoProduct);
  const demo = createDemoCampaign();
  campaigns.set(demo.id, demo);

  return {
    async listProducts() {
      return Array.from(products.values());
    },

    async createCampaign(input: CreateCampaignRequest) {
      const parsed = CreateCampaignRequestSchema.parse(input);
      const productId = idFor("product", products.size + 102);
      const campaignId = idFor("campaign", campaigns.size + 202);
      const timestamp = nowIso();
      const product = ProductSchema.parse({ ...parsed.product, id: productId });
      products.set(productId, product);
      const detail = CampaignDetailSchema.parse({
        id: campaignId,
        productId,
        productTitle: product.title,
        status: "draft",
        createdAt: timestamp,
        updatedAt: timestamp,
        spend: { tokens: 0, providerCredits: 0 },
        stages: defaultStages("draft"),
        events: [
          { id: `${campaignId}-evt-1`, service: "Gateway", action: "Campaign created", status: "Ready", createdAt: timestamp },
          { id: `${campaignId}-evt-2`, service: "Pipeline", action: "Draft saved", status: "Waiting", createdAt: timestamp }
        ],
        scripts: [],
        assets: [],
        agentReviews: [],
        mistakePatterns: [],
        publications: []
      });
      campaigns.set(campaignId, detail);
      return detail;
    },

    async launchCampaign(id: string) {
      const campaign = campaigns.get(id);
      if (!campaign) return undefined;
      const timestamp = nowIso();
      const launched = CampaignDetailSchema.parse({
        ...campaign,
        status: "ingesting",
        updatedAt: timestamp,
        stages: defaultStages("draft").map((stage) => stage.id === "research"
          ? { ...stage, status: "active", detail: "Queued for automated pipeline" }
          : stage),
        events: [
          ...campaign.events,
          { id: `${id}-evt-${campaign.events.length + 1}`, service: "Pipeline", action: "Launch requested", status: "Queued", createdAt: timestamp }
        ]
      });
      campaigns.set(id, launched);
      return launched;
    },

    async listCampaigns() {
      return Array.from(campaigns.values()).map(summaryFrom);
    },

    async getCampaign(id: string) {
      return campaigns.get(id);
    },

    async listEvents(id: string) {
      return campaigns.get(id)?.events ?? [];
    }
  };
}
