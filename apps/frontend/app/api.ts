import type {
  CampaignDetail,
  CampaignSummary,
  Product,
  ProviderCredentialGroup
} from "@adforge/shared-types";

function resolveApiBaseUrl() {
  const baseUrl = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? process.env.API_URL ?? "http://localhost:8080";
  return baseUrl.replace(/\/+$/, "");
}

const apiBaseUrl = resolveApiBaseUrl();

type CampaignListResponse = {
  items: CampaignSummary[];
  pipelineHealth: Record<string, string>;
};

type ProductListResponse = {
  items: Product[];
};

type CredentialResponse = {
  groups: ProviderCredentialGroup[];
};

type CostSummaryResponse = {
  campaigns: number;
  tokens: number;
  providerCredits: number;
  mode: string;
};

const fallbackCampaignId = "00000000-0000-4000-8000-000000000201";
const fallbackProductId = "00000000-0000-4000-8000-000000000101";

export const fallbackCampaign: CampaignDetail = {
  id: fallbackCampaignId,
  productId: fallbackProductId,
  productTitle: "Foldable Desk Stand",
  status: "review",
  createdAt: new Date(0).toISOString(),
  updatedAt: new Date(0).toISOString(),
  spend: { tokens: 0, providerCredits: 0 },
  stages: [
    { id: "research", label: "Research", status: "done", detail: "Product and references ready" },
    { id: "agents", label: "Agents", status: "done", detail: "Specialists collapsed transcript signal" },
    { id: "scripts", label: "Scripts", status: "done", detail: "Scripts checked" },
    { id: "media", label: "Media", status: "active", detail: "Assets waiting for keys" },
    { id: "render", label: "Render", status: "waiting", detail: "Final video next" },
    { id: "publish", label: "Publish", status: "waiting", detail: "Gate before schedule" }
  ],
  events: [
    { id: "evt-1", service: "Gateway", action: "Live gateway offline", status: "Fallback", createdAt: new Date(0).toISOString() }
  ],
  scripts: [{
    id: "script-1",
    hook: "Need a cleaner desk setup?",
    body: ["This disclosed AI ad shows the product in use."],
    cta: "Tap to view the offer.",
    claimsUsed: ["Supports daily desk items"],
    lintStatus: "passed",
    approved: true
  }],
  assets: [{
    id: "00000000-0000-4000-8000-000000000301",
    campaignId: fallbackCampaignId,
    kind: "final_video",
    objectKey: "final/demo.mp4",
    aigcLabel: true
  }],
  agentReviews: [{
    id: "agent-review-1",
    campaignId: fallbackCampaignId,
    agentKey: "routing_synthesizer",
    label: "Routing Synthesizer",
    specialty: "Collapses specialist opinions into one route",
    confidence: 0.88,
    verdict: "ready",
    summary: "Recommended route: practical demo creative, compliance-first script, clear CTA.",
    recommendations: ["Generate scripts using practical demo pacing.", "Prioritize claim-backed clarity over hype."],
    sourceRefs: ["fallback-corpus"],
    createdAt: new Date(0).toISOString()
  }],
  mistakePatterns: [{
    id: "mistake-1",
    campaignId: fallbackCampaignId,
    sourceRef: "bottom-video-cluster",
    mistake: "Slow setup before the product appears.",
    avoidanceRule: "Show the product or result context in the opening two seconds.",
    severity: "high",
    evidence: "Bottom references delay the concrete visual hook.",
    createdAt: new Date(0).toISOString()
  }],
  publications: [{
    id: "00000000-0000-4000-8000-000000000401",
    campaignId: fallbackCampaignId,
    assetId: "00000000-0000-4000-8000-000000000301",
    platform: "tiktok",
    postType: "branded_content",
    caption: "Desk setup demo #ad #AIGC AI-generated content",
    aigcDisclosed: true,
    status: "pending",
    gateReport: { passed: true, errors: [] }
  }]
};

export const fallbackProduct: Product = {
  id: fallbackProductId,
  title: "Foldable Desk Stand",
  niche: "workspace",
  country: "US",
  substantiatedClaims: [{ claim: "Supports daily desk items", evidenceNote: "Product listing shows everyday desk accessories." }],
  fundamentals: { revenue30d: 18000, sales30d: 420, reviewsCount: 132, rating: 4.6 },
  score: 0.78
};

export const fallbackCredentials: CredentialResponse = {
  groups: [{
    id: "external-providers",
    label: "External Providers",
    credentials: [
      { id: "anthropic", label: "Anthropic", envVars: ["ANTHROPIC_API_KEY"], requiredFor: ["Scripts"], status: "missing", notes: "Add before live use." },
      { id: "winninghunter", label: "WinningHunter", envVars: ["WH_API_KEY"], requiredFor: ["Research"], status: "missing", notes: "Add before live use." },
      { id: "elevenlabs", label: "ElevenLabs", envVars: ["ELEVENLABS_API_KEY"], requiredFor: ["Voice and transcripts"], status: "missing", notes: "Optional." },
      { id: "fal", label: "fal.ai", envVars: ["FAL_KEY"], requiredFor: ["Media"], status: "missing", notes: "Add before live use." },
      { id: "higgsfield", label: "Higgsfield", envVars: ["HF_CREDENTIALS"], requiredFor: ["Media"], status: "missing", notes: "Add before live use." },
      { id: "postbridge", label: "PostBridge", envVars: ["POSTBRIDGE_API_KEY"], requiredFor: ["Scheduling"], status: "missing", notes: "Add before live use." }
    ]
  }]
};

async function getJson<T>(path: string): Promise<T | undefined> {
  try {
    const response = await fetch(`${apiBaseUrl}${path}`, { cache: "no-store" });
    if (!response.ok) return undefined;
    return await response.json() as T;
  } catch {
    return undefined;
  }
}

export async function getCampaigns(): Promise<CampaignListResponse> {
  return await getJson<CampaignListResponse>("/api/campaigns") ?? {
    items: [fallbackCampaign],
    pipelineHealth: { gateway: "fallback" }
  };
}

export async function getCampaign(id?: string): Promise<CampaignDetail> {
  if (id) {
    const detail = await getJson<CampaignDetail>(`/api/campaigns/${id}`);
    if (detail) return detail;
  }
  const campaigns = await getCampaigns();
  const first = campaigns.items[0];
  if (first) {
    return await getJson<CampaignDetail>(`/api/campaigns/${first.id}`) ?? fallbackCampaign;
  }
  return fallbackCampaign;
}

export async function getProducts(): Promise<ProductListResponse> {
  return await getJson<ProductListResponse>("/api/products") ?? { items: [fallbackProduct] };
}

export async function getProduct(id?: string): Promise<Product> {
  const products = await getProducts();
  return products.items.find((product) => product.id === id) ?? products.items[0] ?? fallbackProduct;
}

export async function getCredentials(): Promise<CredentialResponse> {
  return await getJson<CredentialResponse>("/api/settings/credentials") ?? fallbackCredentials;
}

export async function getCostSummary(): Promise<CostSummaryResponse> {
  return await getJson<CostSummaryResponse>("/api/costs/summary") ?? {
    campaigns: 1,
    tokens: 0,
    providerCredits: 0,
    mode: "fallback"
  };
}
