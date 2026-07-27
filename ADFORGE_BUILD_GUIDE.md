# ADFORGE — AI UGC-Style Ad Creative Factory
## Master Build Guide for an Agent-Orchestrated Development Team

**Version:** 1.0 · **Target:** Single Ubuntu 24.04 VPS · **Consumer:** An orchestrator agent (e.g., Claude Code) that spawns specialized sub-agents to build the complete application.

---

## 0. HOW TO USE THIS DOCUMENT (READ FIRST, ORCHESTRATOR)

This document is the **single source of truth** for building ADFORGE. It is written so that an orchestrator agent can:

1. Read **Section 1 (Compliance Guardrails)** and treat every rule there as a **hard constraint** — any sub-agent output that violates them must be rejected and regenerated.
2. Spawn the sub-agents defined in **Section 12**, each with a scoped mission, file ownership, and Definition of Done.
3. Execute the **Phased Build Plan (Section 13)** in order. A phase is complete only when its acceptance tests pass.
4. Never invent endpoints, schemas, or env vars — everything is specified here. If something is ambiguous, the orchestrator asks the human, it does not guess.

**Orchestrator task protocol:**

```
for phase in build_plan:
    for task in phase.tasks:
        agent = spawn(task.owner_agent)
        agent.context = [Section 1, task.spec_sections, repo state]
        result = agent.execute(task)
        run(task.acceptance_tests)
        if fail -> agent.fix (max 3 attempts) -> escalate to human
    commit + tag phase
```

---

## 1. PRODUCT DEFINITION & NON-NEGOTIABLE COMPLIANCE GUARDRAILS

### 1.1 What ADFORGE is

ADFORGE is a self-hosted pipeline that turns **product research → ad scripts → AI-generated ad videos → scheduled publishing**, for TikTok-Shop-style products. It produces **disclosed, AI-generated advertising creative** in a casual, handheld, "UGC-style" aesthetic.

### 1.2 What ADFORGE is NOT (hard constraints — bake into code, prompts, and UI)

These constraints exist because of the **FTC Consumer Reviews and Testimonials Rule (16 CFR Part 465, effective Oct 21, 2024)** — which bans AI-generated testimonials from persons who do not exist or did not use the product, with civil penalties up to ~$51,744 per violation — and **TikTok's AIGC policies** (mandatory labels on realistic synthetic media; C2PA auto-detection; TikTok Shop AIGC rules; virtual influencers barred from experience-based claims).

| # | Rule | Enforcement point in code |
|---|------|---------------------------|
| G1 | **No fabricated personal-experience claims by synthetic personas.** Banned patterns: "I used this for X days", "this changed my skin/life", "my results", first-person before/after claims. Allowed: feature demos, "designed to…", offer/price framing, third-person benefit statements, questions/hooks. | `llm-service` script linter (§6.6) rejects scripts; regeneration loop. |
| G2 | **Every published asset carries AI disclosure.** `aigc_label = true` is required metadata; publish-service refuses to schedule without it. Captions include `#AIGC` / "AI-generated" per platform norms; TikTok's native AIGC toggle is enabled where the API supports it. | `publish-service` compliance gate (§9.4). |
| G3 | **No de-identification of AI output.** Post-processing (speed/grain/sharpen) is aesthetic only. Never strip C2PA/provenance metadata; never add steps whose purpose is defeating AI detection. | `render-worker` uses a fixed ffmpeg filter chain (§8); no metadata-stripping flags. |
| G4 | **No 1:1 cloning of an identifiable creator.** Style learning operates on a corpus (≥10 videos from ≥5 distinct creators) and extracts *structural patterns* (hook archetypes, pacing, CTA formats), never "write in the voice of @handle". | `llm-service` pattern-extraction prompt (§6.4); analytics-service stores corpus provenance. |
| G5 | **Claims substantiation.** Every product claim in a script must map to a `substantiated_claims[]` entry the operator provided for that product. Scripts referencing unsupported claims are rejected. | Campaign creation requires `substantiated_claims`; linter cross-checks (§6.6). |
| G6 | **Ads are ads.** Product promotion is published as branded/commercial content (branded-content toggle / Spark Ads path), not disguised as organic customer posts. | `publish-service` post-type field; UI copy. |

The orchestrator must reject any sub-agent code, prompt, or UI copy that weakens G1–G6.

---

## 2. SYSTEM ARCHITECTURE

### 2.1 Topology (single VPS, Docker Compose)

```
                        ┌──────────────────────── Ubuntu 24.04 VPS ───────────────────────┐
 Internet ── Nginx ─────┤                                                                  │
  (TLS, reverse proxy)  │  frontend (Next.js, :3000)                                       │
                        │  gateway  (Fastify BFF, :8080)  ── auth, rate-limit, fan-out     │
                        │                                                                  │
                        │  analytics-service (:8081)   llm-service (:8082)                 │
                        │  media-service     (:8083)   publish-service (:8084)             │
                        │  pipeline-workers  (BullMQ consumers, no port)                   │
                        │  render-worker     (ffmpeg, no port)                             │
                        │  whisper-worker    (faster-whisper, no port)                     │
                        │                                                                  │
                        │  postgres:16 (:5432)   redis:7 (:6379)   minio (:9000/:9001)     │
                        │  uptime-kuma (:3001, optional)                                   │
                        └──────────────────────────────────────────────────────────────────┘
External APIs: WinningHunter/analytics upstream · Anthropic (Claude) · ElevenLabs (Scribe STT + TTS)
               Higgsfield / Seedance (video) · image model (Higgsfield Soul or fal.ai FLUX) · PostBridge
```

### 2.2 Canonical data flow (campaign lifecycle)

```
[1] RESEARCH   analytics-service: niches → products → reference videos (corpus)
[2] INGEST     whisper-worker OR ElevenLabs Scribe: video/audio → transcripts
[3] PATTERNS   llm-service: corpus transcripts → StylePatternProfile (structural, multi-creator)
[4] SCRIPTS    llm-service: patterns + product + substantiated_claims → N scripts (linted, G1/G5)
[5] PERSONAS   llm-service: product + niche → 5 ad-character personas (JSON)
[6] IMAGES     media-service: persona + product image → actor-holding-product stills
[7] SCENES     llm-service: script + persona + image desc → ScenePlan JSON
[8] VIDEO      media-service: ScenePlan → prompt → Higgsfield/Seedance job → webhook → raw.mp4
[9] RENDER     render-worker: ffmpeg (1.1x, grain, unsharp, captions) → final.mp4 (provenance kept)
[10] PUBLISH   publish-service: compliance gate (G2/G6) → PostBridge schedule → posted
```

Every arrow is a queued job with retries; state lives in Postgres; artifacts in MinIO.

### 2.3 Tech choices (fixed — do not substitute without human approval)

| Concern | Choice | Why |
|---|---|---|
| Runtime | Node.js 22 LTS, TypeScript 5.x everywhere (except whisper-worker: Python 3.12) | one toolchain, shared types |
| HTTP framework | Fastify 5 | speed, schema validation via TypeBox |
| Queue | BullMQ on Redis 7 | mature, delayed jobs, retries/backoff |
| DB | Postgres 16 + Drizzle ORM | typed schema, migrations |
| Object storage | MinIO (S3-compatible) | self-hosted, presigned URLs |
| STT | faster-whisper (self-hosted, default) with ElevenLabs Scribe as pluggable alternative | cost vs. accuracy toggle |
| LLM | Anthropic Claude via `@anthropic-ai/sdk` — `claude-sonnet-4-6` for creative tasks, `claude-haiku-4-5-20251001` for structured JSON extraction | quality/cost split; docs: https://docs.claude.com/en/api/overview |
| Video gen | Adapter pattern: `higgsfield` and `seedance` (via fal.ai or BytePlus) drivers behind one interface | provider churn resistance |
| Frontend | Next.js 15 (App Router) + Tailwind + shadcn/ui + TanStack Query | fast, typed, componentized |
| Monorepo | pnpm workspaces + Turborepo | shared packages |

### 2.4 Monorepo layout

```
adforge/
├── apps/
│   ├── frontend/                 # Next.js 15
│   └── gateway/                  # Fastify BFF
├── services/
│   ├── analytics-service/
│   ├── llm-service/
│   ├── media-service/
│   ├── publish-service/
│   ├── pipeline-workers/         # BullMQ consumers (campaign state machine)
│   ├── render-worker/            # ffmpeg
│   └── whisper-worker/           # Python, faster-whisper
├── packages/
│   ├── shared-types/             # zod schemas + TS types (single source of truth)
│   ├── db/                       # drizzle schema + migrations + client
│   ├── queue/                    # BullMQ queue defs + job payload types
│   ├── storage/                  # MinIO client helpers (put/get/presign)
│   └── compliance/               # G1–G6 linters + publish gate (shared)
├── infra/
│   ├── docker-compose.yml
│   ├── nginx/adforge.conf
│   ├── scripts/vps-bootstrap.sh
│   └── backup/pg-backup.sh
├── .env.example
├── turbo.json
└── pnpm-workspace.yaml
```

---

## 3. INFRASTRUCTURE (VPS + DOCKER)

### 3.1 VPS bootstrap (`infra/scripts/vps-bootstrap.sh`)

Requirements: Ubuntu 24.04, ≥4 vCPU, ≥8 GB RAM (faster-whisper `small` runs CPU-only; use `medium` if ≥16 GB), ≥80 GB disk.

```bash
#!/usr/bin/env bash
set -euo pipefail

apt-get update && apt-get upgrade -y
apt-get install -y ca-certificates curl gnupg ufw fail2ban git ffmpeg

# Docker
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update && apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin

# Firewall: only SSH + HTTP(S)
ufw default deny incoming && ufw default allow outgoing
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp
ufw --force enable

# Non-root deploy user
useradd -m -s /bin/bash deploy && usermod -aG docker deploy

# Swap (helps whisper on small VPS)
fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
echo '/swapfile none swap sw 0 0' >> /etc/fstab
```

TLS: run Nginx on the host (or `nginx:alpine` container) with certbot:
`certbot --nginx -d app.yourdomain.com -d api.yourdomain.com`.

### 3.2 `infra/docker-compose.yml`

```yaml
name: adforge
services:
  postgres:
    image: postgres:16-alpine
    environment:
      POSTGRES_USER: adforge
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: adforge
    volumes: [pgdata:/var/lib/postgresql/data]
    healthcheck: { test: ["CMD-SHELL", "pg_isready -U adforge"], interval: 5s, retries: 10 }
    restart: unless-stopped

  redis:
    image: redis:7-alpine
    command: ["redis-server", "--appendonly", "yes"]
    volumes: [redisdata:/data]
    restart: unless-stopped

  minio:
    image: minio/minio
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: ${MINIO_ROOT_USER}
      MINIO_ROOT_PASSWORD: ${MINIO_ROOT_PASSWORD}
    volumes: [miniodata:/data]
    restart: unless-stopped

  gateway:
    build: { context: .., dockerfile: apps/gateway/Dockerfile }
    env_file: [../.env]
    depends_on: { postgres: { condition: service_healthy }, redis: { condition: service_started } }
    ports: ["127.0.0.1:8080:8080"]
    restart: unless-stopped

  frontend:
    build: { context: .., dockerfile: apps/frontend/Dockerfile }
    env_file: [../.env]
    ports: ["127.0.0.1:3000:3000"]
    restart: unless-stopped

  analytics-service:
    build: { context: .., dockerfile: services/analytics-service/Dockerfile }
    env_file: [../.env]
    depends_on: [postgres, redis]
    restart: unless-stopped

  llm-service:
    build: { context: .., dockerfile: services/llm-service/Dockerfile }
    env_file: [../.env]
    depends_on: [postgres, redis]
    restart: unless-stopped

  media-service:
    build: { context: .., dockerfile: services/media-service/Dockerfile }
    env_file: [../.env]
    depends_on: [postgres, redis, minio]
    ports: ["127.0.0.1:8083:8083"]   # webhook path proxied by nginx
    restart: unless-stopped

  publish-service:
    build: { context: .., dockerfile: services/publish-service/Dockerfile }
    env_file: [../.env]
    depends_on: [postgres, redis]
    restart: unless-stopped

  pipeline-workers:
    build: { context: .., dockerfile: services/pipeline-workers/Dockerfile }
    env_file: [../.env]
    depends_on: [postgres, redis, minio]
    restart: unless-stopped

  render-worker:
    build: { context: .., dockerfile: services/render-worker/Dockerfile }  # includes ffmpeg
    env_file: [../.env]
    depends_on: [redis, minio]
    restart: unless-stopped

  whisper-worker:
    build: { context: .., dockerfile: services/whisper-worker/Dockerfile } # python + faster-whisper
    env_file: [../.env]
    depends_on: [redis, minio]
    restart: unless-stopped

volumes: { pgdata: {}, redisdata: {}, miniodata: {} }
```

### 3.3 Nginx (`infra/nginx/adforge.conf`) — routes

```
app.yourdomain.com      → 127.0.0.1:3000            (frontend)
api.yourdomain.com/     → 127.0.0.1:8080            (gateway)
api.yourdomain.com/webhooks/media/ → 127.0.0.1:8083 (media-service webhooks, direct)
client_max_body_size 200m;  # product image / reference video uploads
```

### 3.4 Backups

`infra/backup/pg-backup.sh` (cron `0 3 * * *`): `pg_dump | gzip` to MinIO bucket `backups/` + retain 14 days. MinIO data volume mirrored off-box weekly (rclone to any S3/B2) — operator's choice.

---

## 4. DATA LAYER

### 4.1 Postgres schema (Drizzle — canonical; SQL shown for clarity)

```sql
-- operators & auth (single-tenant to start, but keyed for future multi-tenant)
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text UNIQUE NOT NULL,
  password_hash text NOT NULL,           -- argon2id
  role          text NOT NULL DEFAULT 'operator',
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_id          text,                     -- upstream analytics id
  title                text NOT NULL,
  niche                text NOT NULL,
  country              text NOT NULL DEFAULT 'US',
  image_key            text,                     -- MinIO object key
  substantiated_claims jsonb NOT NULL DEFAULT '[]',  -- G5: [{claim, evidence_note}]
  fundamentals         jsonb,                    -- revenue, sales, rating, reviews, growth
  score                numeric,
  created_at           timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reference_videos (               -- corpus for pattern extraction (G4)
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  niche        text NOT NULL,
  source_url   text NOT NULL,
  creator_ref  text NOT NULL,                 -- anonymized handle hash; ≥5 distinct required
  audio_key    text,                          -- MinIO
  transcript   text,
  transcript_provider text,                   -- 'whisper' | 'elevenlabs_scribe'
  metrics      jsonb,                         -- views, likes, shares
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE style_profiles (                 -- output of PATTERNS step
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  niche        text NOT NULL,
  corpus_ids   uuid[] NOT NULL,
  distinct_creators int NOT NULL,             -- must be >= 5 (G4)
  profile      jsonb NOT NULL,                -- StylePatternProfile JSON (§6.4)
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE campaigns (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id),
  product_id    uuid NOT NULL REFERENCES products(id),
  style_profile_id uuid REFERENCES style_profiles(id),
  status        text NOT NULL DEFAULT 'draft',
  -- draft → ingesting → patterning → scripting → casting → imaging
  -- → scening → generating → rendering → review → publishing → complete | failed
  config        jsonb NOT NULL DEFAULT '{}',  -- n_scripts, n_personas, video_provider, durations
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE scripts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id  uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  persona_id   uuid,
  content      jsonb NOT NULL,      -- {hook, body[], cta}
  lint_status  text NOT NULL,       -- 'passed' | 'rejected'
  lint_report  jsonb,               -- G1/G5 violations found (kept for audit)
  approved     boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE personas (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id  uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  spec         jsonb NOT NULL,      -- PersonaSpec JSON (§6.5)
  image_key    text,                -- generated actor still (MinIO)
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE scene_plans (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id  uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  script_id    uuid NOT NULL REFERENCES scripts(id),
  persona_id   uuid NOT NULL REFERENCES personas(id),
  plan         jsonb NOT NULL,      -- ScenePlan JSON (§6.7)
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE media_jobs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id       uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  scene_plan_id     uuid REFERENCES scene_plans(id),
  kind              text NOT NULL,   -- 'image' | 'text2video' | 'image_audio2video'
  provider          text NOT NULL,   -- 'higgsfield' | 'seedance' | 'fal_flux'
  provider_job_id   text,
  status            text NOT NULL DEFAULT 'queued', -- queued|processing|completed|failed
  request_payload   jsonb NOT NULL,
  provider_response jsonb,
  result_keys       jsonb,           -- {raw, min} MinIO keys
  error             text,
  attempts          int NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE assets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id  uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  media_job_id uuid REFERENCES media_jobs(id),
  kind         text NOT NULL,        -- 'raw_video' | 'final_video' | 'actor_image' | 'voiceover'
  object_key   text NOT NULL,
  aigc_label   boolean NOT NULL DEFAULT true,   -- G2: immutable true for generated assets
  meta         jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE publications (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id    uuid NOT NULL REFERENCES campaigns(id),
  asset_id       uuid NOT NULL REFERENCES assets(id),
  platform       text NOT NULL DEFAULT 'tiktok',
  post_type      text NOT NULL,     -- 'branded_content' | 'spark_ad'  (G6: no plain 'organic')
  caption        text NOT NULL,
  aigc_disclosed boolean NOT NULL,  -- must be true to pass gate (G2)
  scheduled_at   timestamptz,
  provider       text NOT NULL DEFAULT 'postbridge',
  provider_ref   text,
  status         text NOT NULL DEFAULT 'pending', -- pending|scheduled|posted|failed|blocked
  gate_report    jsonb,             -- compliance gate output, audit trail
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pipeline_jobs (        -- generic step tracking for the state machine
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id  uuid NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  step         text NOT NULL,
  status       text NOT NULL DEFAULT 'queued',
  attempts     int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 3,
  payload      jsonb,
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON pipeline_jobs (campaign_id, step);
CREATE INDEX ON media_jobs (provider_job_id);
```

### 4.2 Queues (`packages/queue`)

BullMQ queues, one per step, with typed payloads from `shared-types`:

| Queue | Producer | Consumer | Payload |
|---|---|---|---|
| `ingest.transcribe` | pipeline-workers | whisper-worker | `{referenceVideoId, audioKey, provider}` |
| `llm.patterns` | pipeline-workers | pipeline-workers→llm-service | `{campaignId, corpusIds}` |
| `llm.scripts` | pipeline-workers | " | `{campaignId, styleProfileId, productId}` |
| `llm.personas` | pipeline-workers | " | `{campaignId, productId}` |
| `llm.scenes` | pipeline-workers | " | `{campaignId, scriptId, personaId}` |
| `media.image` | pipeline-workers | media-service | `{campaignId, personaId, productImageKey}` |
| `media.video` | pipeline-workers | media-service | `{campaignId, scenePlanId, provider}` |
| `render.final` | media webhook | render-worker | `{campaignId, mediaJobId, rawKey}` |
| `publish.schedule` | pipeline-workers | publish-service | `{campaignId, assetId, publicationDraftId}` |

Default job options: `attempts: 3, backoff: {type:'exponential', delay: 15000}, removeOnComplete: 1000`.

### 4.3 MinIO buckets

`uploads/` (product images, reference audio) · `assets/` (generated images/videos) · `final/` (rendered) · `backups/`. All access via presigned URLs from `packages/storage`; nothing public.

---

## 5. ANALYTICS-SERVICE (port 8081)

Wraps the upstream TikTok Shop analytics provider (WinningHunter or equivalent) behind normalized endpoints. All routes are internal (gateway-only); auth via shared `INTERNAL_API_KEY` header.

### 5.1 Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/niches?country&period&minRevenue&limit` | Ranked niches (aggregated from product explorer, cached daily) |
| GET | `/products?country&period&category&q&sortBy&limit&offset` | Product search with fundamentals + `score` |
| GET | `/products/:id` | Product detail: totals + daily history time-series |
| GET | `/creators/:id/products?period&limit&page` | Products a creator promoted (for corpus discovery) |
| GET | `/videos/:id` | Video metadata + engagement metrics |
| POST | `/corpus` | Register reference videos for a niche `{niche, items:[{sourceUrl, creatorRef, metrics}]}` — enforces ≥5 distinct `creatorRef` per corpus (G4) |
| GET | `/suggestions?type&q&limit` | Autocomplete |

### 5.2 Upstream client

`src/clients/upstream.ts` — axios instance, `X-API-Key` from env, per-endpoint mapping functions, response normalization to `shared-types`. **All upstream shapes are isolated here**; nothing outside this file imports upstream types.

### 5.3 Scoring (`src/services/scoring.ts`)

```ts
export function scoreProduct(p: ProductFundamentals, history: HistoryPoint[]): number {
  const revenue = norm(p.revenue30d, NICHE_P95.revenue);
  const growth  = clamp01(growthRate(history));         // last 7d vs prior 7d
  const reviews = norm(p.reviewsCount, NICHE_P95.reviews);
  const shop    = clamp01((p.shopRating ?? 3.5) / 5) * clamp01((p.shopPerformance ?? 70) / 100);
  return 0.4 * revenue + 0.3 * growth + 0.2 * reviews + 0.1 * shop;
}
```

### 5.4 Caching & cron

Redis cache (`cache:products:{hash}`, TTL 6 h). Nightly cron (BullMQ repeatable job) precomputes top-20 niches per country into `niche_rankings` materialized rows to minimize upstream credits.

---

## 6. LLM-SERVICE (port 8082) — Claude integration

### 6.1 Client & models

```ts
import Anthropic from '@anthropic-ai/sdk';
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export const MODELS = {
  creative:   'claude-sonnet-4-6',            // scripts, scene plans
  structured: 'claude-haiku-4-5-20251001',    // pattern extraction, personas, linting assist
};
```

Every call: `max_tokens` sized per task, `temperature` 0.7 (scripts) / 0.3 (JSON), retries on 429/5xx with exponential backoff (max 4), and **strict Zod validation of parsed JSON output** — invalid JSON triggers one repair round-trip ("Your previous output failed schema validation: <errors>. Return corrected JSON only.") before failing the job. Docs: https://docs.claude.com/en/api/overview

### 6.2 Endpoints

| Method | Path | In → Out |
|---|---|---|
| POST | `/patterns/extract` | `{transcripts:[{creatorRef,text,metrics}]}` → `StylePatternProfile` |
| POST | `/scripts/generate` | `{styleProfile, product, substantiatedClaims, n}` → `Script[]` (pre-linted) |
| POST | `/personas/generate` | `{product, niche, n:5}` → `PersonaSpec[]` |
| POST | `/scenes/breakdown` | `{script, persona, productImageDesc, style}` → `ScenePlan` |
| POST | `/lint/script` | `{script, substantiatedClaims}` → `LintReport` |

### 6.3 Shared JSON schemas (in `packages/shared-types`, Zod)

```ts
export const StylePatternProfile = z.object({
  niche: z.string(),
  hookArchetypes: z.array(z.object({ name: z.string(), template: z.string(), whenToUse: z.string() })),
  pacing: z.object({ avgWordsPerSecond: z.number(), sentenceLength: z.string(), cutFrequency: z.string() }),
  ctaFormats: z.array(z.string()),
  toneMarkers: z.array(z.string()),        // e.g., "conversational", "direct address"
  structureBeats: z.array(z.string()),     // e.g., ["hook","problem","demo","offer","cta"]
});

export const Script = z.object({
  id: z.string(),
  hook: z.string(),
  body: z.array(z.string()),               // beats, each 1–2 sentences
  cta: z.string(),
  claimsUsed: z.array(z.string()),         // must ⊆ substantiatedClaims (G5)
});

export const PersonaSpec = z.object({
  name: z.string(),                        // character name, not a real person
  ageRange: z.string(),
  vibe: z.string(),
  setting: z.string(),
  visualDescription: z.string(),           // for image gen
  angle: z.string(),                       // which product benefit this character showcases
});

export const Scene = z.object({
  sceneNumber: z.number().int(), durationSec: z.number(),
  cameraFrame: z.string(), action: z.string(),
  onScreenText: z.string().optional(), voiceoverLine: z.string().optional(),
  notesForModel: z.string().optional(),
});
export const ScenePlan = z.object({
  totalDurationSec: z.number().max(30),
  aspectRatio: z.literal('9:16'),
  scenes: z.array(Scene).min(1).max(8),
  persona: PersonaSpec,
  styleFlags: z.object({ handheldIphoneAesthetic: z.boolean(), aigcLabeled: z.literal(true) }),
});
```

### 6.4 Prompt — pattern extraction (G4-safe)

System prompt (verbatim, keep in `prompts/patterns.system.md`):

```
You analyze a corpus of short-form ad transcripts from MULTIPLE creators to extract
STRUCTURAL patterns only: hook archetypes, pacing, story beats, CTA formats, tone markers.

Rules:
- Never produce a profile that imitates one identifiable creator. If the corpus is dominated
  by one voice, generalize across all inputs.
- Output patterns as reusable templates with placeholders, never verbatim lines from inputs.
- Return ONLY JSON matching the StylePatternProfile schema. No prose.
```

Service-side guard: refuse to run if `distinct(creatorRef) < 5` (return 422 `CORPUS_TOO_NARROW`).

### 6.5 Prompt — script generation (G1/G5-safe)

System prompt (`prompts/scripts.system.md`):

```
You write short-form video AD scripts (15–30s) for a disclosed AI-generated advertisement.
The on-screen character is a fictional ad persona, NOT a real customer.

HARD RULES (violations make the output unusable):
1. NEVER write first-person experience/results claims for the persona:
   banned: "I used…", "after X days my…", "this changed my…", "my results", before/after
   personal claims, or any implication the persona personally used the product over time.
2. Allowed framings: demonstrations ("watch what happens when…"), product facts from the
   provided SUBSTANTIATED CLAIMS list, "designed to…", questions/hooks, offer & price framing,
   third-person social proof ONLY if it appears in SUBSTANTIATED CLAIMS (e.g., "rated 4.8 by
   12,000 buyers" when provided).
3. Every factual product claim must come from SUBSTANTIATED CLAIMS. List the ones you used
   in claimsUsed. Do not invent statistics, results, or timelines.
4. Follow the provided StylePatternProfile beats/pacing/hook archetypes.
Return ONLY a JSON array of Script objects.
```

### 6.6 Compliance linter (`packages/compliance/scriptLint.ts`) — deterministic, runs after every generation

```ts
const BANNED = [
  /\bI (used|tried|took|applied|bought)\b/i,
  /\b(after|in) \d+\s*(days?|weeks?|months?)\b.*\b(my|me|I)\b/i,
  /\bchanged my\b/i, /\bmy (skin|hair|life|results|routine) (is|are|was|were|looks?|changed)\b/i,
  /\bbefore and after\b/i, /\bI can'?t believe\b/i, /\bit worked for me\b/i,
];

export function lintScript(s: Script, claims: string[]): LintReport {
  const text = [s.hook, ...s.body, s.cta].join(' ');
  const violations = BANNED.filter(rx => rx.test(text)).map(rx => ({ rule: 'G1', pattern: rx.source }));
  const unsupported = s.claimsUsed.filter(c => !claims.includes(c));
  if (unsupported.length) violations.push({ rule: 'G5', pattern: unsupported.join('; ') });
  // numeric-claim sweep: any number+unit in text must appear inside a substantiated claim
  for (const m of text.matchAll(/\d+(\.\d+)?\s*(%|days?|weeks?|stars?|reviews?|buyers?)/gi)) {
    if (!claims.some(c => c.includes(m[0]))) violations.push({ rule: 'G5', pattern: m[0] });
  }
  return { passed: violations.length === 0, violations };
}
```

Rejected scripts → one regeneration with the lint report injected; second failure → mark `rejected`, surface in UI for human edit. Lint reports are stored (audit trail).

### 6.7 Prompt — scene breakdown

Input: approved script + persona + product image description. Output: `ScenePlan` (schema above). Style guidance included: *"handheld smartphone aesthetic, natural imperfect lighting, casual environment"* — *aesthetic direction only; the video will carry an AI-generated label (styleFlags.aigcLabeled is always true).* Temperature 0.5, model `structured`.

---

## 7. MEDIA-SERVICE (port 8083)

### 7.1 Provider adapter interface (`src/providers/types.ts`)

```ts
export interface VideoProvider {
  name: 'higgsfield' | 'seedance';
  textToVideo(req: { prompt: string; durationSec: number; aspectRatio: '9:16';
                     seed?: number; webhookUrl: string }): Promise<{ providerJobId: string }>;
  imageAudioToVideo?(req: { imageUrl: string; audioUrl: string; prompt: string;
                            durationSec: number; webhookUrl: string }): Promise<{ providerJobId: string }>;
  parseWebhook(headers: Record<string,string>, body: unknown):
    { providerJobId: string; status: 'completed'|'failed'; resultUrls?: { raw?: string; min?: string }; error?: string };
}
export interface ImageProvider {
  name: 'higgsfield_soul' | 'fal_flux';
  generate(req: { prompt: string; refImageUrl?: string; n: number }): Promise<{ urls: string[] }>;
}
```

Drivers: `higgsfield.ts` (hf-api-key / hf-secret headers, `/v1/text2video/*`, `/v1/speak/higgsfield`, webhook secret), `seedance.ts` (via fal.ai queue API or BytePlus ARK — pick ONE at build time via `VIDEO_PROVIDER` env; implement fal.ai first: submit → webhook/poll). **The builder agent must fetch current provider docs at build time and adjust paths/params; the adapter boundary is what's fixed.**

### 7.2 Prompt builder (`src/services/promptBuilder.ts`)

```ts
export function buildVideoPrompt(plan: ScenePlan, product: Product): string {
  const header = [
    `${plan.totalDurationSec}-second vertical 9:16 short-form ad, handheld smartphone aesthetic,`,
    `natural imperfect lighting, casual real-world environment.`,
    `On-screen character: ${plan.persona.name}, ${plan.persona.vibe}, in ${plan.persona.setting}.`,
    `Product: ${product.title}.`,
  ].join(' ');
  const scenes = plan.scenes.map(s =>
    `Scene ${s.sceneNumber} (${s.durationSec}s, ${s.cameraFrame}): ${s.action}.` +
    (s.onScreenText ? ` On-screen text: "${s.onScreenText}".` : '') +
    (s.voiceoverLine ? ` Voiceover: "${s.voiceoverLine}".` : '') +
    (s.notesForModel ? ` ${s.notesForModel}` : '')
  ).join(' ');
  return `${header} ${scenes} Multi-shot feel with quick cuts between scenes.`;
}
```

Note what is **absent** by design (G3): no "undetectable", no "looks 100% real not AI" instructions.

### 7.3 Endpoints & flow

| Method | Path | Notes |
|---|---|---|
| POST | `/images/generate-actor` | persona + product image → n stills → MinIO `assets/` → `personas.image_key` |
| POST | `/videos/generate` | scenePlanId → build prompt → provider job → `media_jobs` row (`queued`) |
| GET  | `/jobs/:id` | status + presigned result URLs |
| POST | `/webhooks/:provider` | verify secret → download results → store to MinIO → update `media_jobs` → enqueue `render.final` |

Webhook handler downloads provider URLs immediately (they expire) with streaming to MinIO, then ACKs 200. Poll fallback: repeatable BullMQ job every 60 s for `processing` jobs older than 10 min (webhook loss recovery).

---

## 8. RENDER-WORKER (ffmpeg)

Consumes `render.final`. Fixed filter chain — replaces CapCut entirely (1.1× speed, film grain, sharpen), optional burned captions, thumbnail extraction. **No metadata-stripping flags (G3)**; `-map_metadata 0` preserves source metadata.

```bash
ffmpeg -y -i raw.mp4 \
  -filter_complex "\
    [0:v]setpts=PTS/1.1,\
    noise=alls=12:allf=t+u,\
    unsharp=5:5:0.4:5:5:0.0,\
    scale=1080:1920:force_original_aspect_ratio=decrease,\
    pad=1080:1920:(ow-iw)/2:(oh-ih)/2[v];\
    [0:a]atempo=1.1[a]" \
  -map "[v]" -map "[a]" -map_metadata 0 \
  -c:v libx264 -preset medium -crf 20 -c:a aac -b:a 128k \
  final.mp4
```

Mapping to the original spec: `setpts/atempo=1.1` = 1.1× speed-up; `noise alls=12` ≈ 20 % film grain; `unsharp 0.4` ≈ 20 % sharpness. Tunables in env: `RENDER_SPEED`, `RENDER_GRAIN`, `RENDER_SHARPEN`. Output → MinIO `final/`, `assets` row (`kind='final_video'`, `aigc_label=true`), campaign step → `review`.

Optional voiceover path: ElevenLabs TTS (`ELEVENLABS_API_KEY`) generates VO from `voiceoverLine`s → mixed via `amix` before atempo; store as `kind='voiceover'`.

---

## 9. PUBLISH-SERVICE (port 8084)

### 9.1 PostBridge client

`POST https://api.post-bridge.com` upload + schedule endpoints (builder agent: fetch current PostBridge API docs at build time; isolate in `src/clients/postbridge.ts`). Media upload via presigned MinIO URL → PostBridge media → create scheduled post per connected TikTok account.

### 9.2 Caption composer

```
{hook-derived caption} {product hashtags} #ad #AIGC
+ "AI-generated content" appended when the platform lacks a native AIGC toggle field
```

### 9.3 Endpoints

| Method | Path | Purpose |
|---|---|---|
| POST | `/publications` | Create draft: asset, caption, post_type, schedule |
| POST | `/publications/:id/schedule` | Runs compliance gate → PostBridge |
| GET  | `/publications?campaignId` | Status board |

### 9.4 Compliance gate (`packages/compliance/publishGate.ts`) — G2/G6, blocking

```ts
export function publishGate(pub: PublicationDraft, asset: Asset, script: Script): GateResult {
  const errors: string[] = [];
  if (!asset.aigc_label) errors.push('G2: asset missing aigc_label');
  if (!pub.aigc_disclosed) errors.push('G2: publication missing AI disclosure');
  if (!/#AIGC|AI[- ]generated/i.test(pub.caption)) errors.push('G2: caption lacks AI disclosure');
  if (!['branded_content','spark_ad'].includes(pub.post_type)) errors.push('G6: post_type must be commercial');
  if (script.lint_status !== 'passed' || !script.approved) errors.push('G1/G5: script not approved+linted');
  return { passed: errors.length === 0, errors };
}
```

Gate failure ⇒ `publications.status='blocked'` + `gate_report` stored; UI shows exactly what to fix. There is deliberately **no override flag**.

---

## 10. PIPELINE-WORKERS (campaign state machine)

One consumer service advancing campaigns through the §2.2 flow. Transition table:

| Current status | Completed step | Enqueue next | New status |
|---|---|---|---|
| draft → (user starts) | — | `ingest.transcribe` × corpus | ingesting |
| ingesting | all transcripts done | `llm.patterns` | patterning |
| patterning | style profile stored | `llm.scripts`, `llm.personas` (parallel) | scripting/casting |
| scripting+casting | ≥1 approved script & personas ready | `media.image` × personas | imaging |
| imaging | actor stills stored | `llm.scenes` × (script,persona) pairs | scening |
| scening | scene plans stored | `media.video` × plans | generating |
| generating | media webhook completed | `render.final` | rendering |
| rendering | final assets stored | — (human review in UI) | review |
| review (user approves) | — | `publish.schedule` | publishing |
| publishing | PostBridge confirms | — | complete |

Rules: fan-out steps track counts in `pipeline_jobs`; step failure after `max_attempts` ⇒ campaign `failed` with resumable retry from the failed step (idempotent handlers keyed by `(campaign_id, step, entity_id)`). Human-in-the-loop points: **script approval** and **final review** are mandatory UI actions, not skippable.

---

## 11. FRONTEND (Next.js 15, App Router)

### 11.1 Design direction

Dark-mode developer-tool aesthetic (Linear/Vercel/Stripe register): near-black `#0A0A0B` surfaces, 1px `#1F1F23` borders, single accent (electric violet `#7C5CFC`), Inter for UI + JetBrains Mono for data, generous whitespace, no gradients-everywhere. Subtle motion (150 ms ease-out) on state changes only. shadcn/ui as the component base, customized tokens.

### 11.2 Routes

```
/login
/                          Dashboard: campaign cards + pipeline health strip
/explore                   Niche & product explorer (tables, score badges, sparklines)
/products/[id]             Fundamentals + history chart + "substantiated claims" editor (G5 entry point)
/campaigns/new             4-step wizard: Product → Corpus → Config → Launch
/campaigns/[id]            Pipeline timeline (10 steps, live via SSE), tabs:
                             Scripts (lint badges, approve/edit) · Personas · Scenes ·
                             Assets (video previews) · Publications (gate reports)
/settings                  API keys status, provider selection, connected accounts, compliance page
```

### 11.3 Key components

- `PipelineTimeline` — 10-node stepper, per-node status (queued/running/done/failed), retry button on failed nodes.
- `ScriptCard` — hook/body/cta rendering, `LintBadge` (green PASSED / red list of G1/G5 violations), inline edit → re-lint on save, Approve toggle.
- `AssetPlayer` — 9:16 preview with presigned URL, raw-vs-final A/B switch, permanent "AI-generated" chip overlay in-app (reinforces G2 culture).
- `GateReportPanel` — verbatim gate errors with one-click fixes (e.g., "Add #AIGC to caption").
- `ClaimsEditor` — claim + evidence-note pairs; warns that scripts can only use listed claims.
- Data fetching: TanStack Query against gateway; live updates via SSE endpoint `/api/campaigns/:id/events` (gateway relays Redis pub/sub `campaign:{id}` channel).

### 11.4 Gateway (BFF, port 8080)

Fastify: session auth (argon2id + secure cookies), rate limiting (`@fastify/rate-limit`), request fan-out to the four services with `INTERNAL_API_KEY`, SSE relay, presigned-URL minting via `packages/storage`. Zod-validated request/response on every route (shared-types).

---

## 12. AGENT TEAM DEFINITIONS (for the orchestrator to spawn)

Every agent receives: Section 1 (guardrails), its spec sections, current repo state. Every agent's DoD includes: TypeScript strict passes, unit tests written & green, no G1–G6 violations, README for its package.

| Agent | Mission | Owns | Spec | Definition of Done |
|---|---|---|---|---|
| **A0 infra** | VPS bootstrap, Docker Compose, Nginx, TLS, backups, CI (GitHub Actions: lint+test+build) | `infra/`, root configs | §3 | `docker compose up` green; https reachable; backup cron verified |
| **A1 foundations** | shared-types (all Zod schemas), db (Drizzle schema+migrations), queue, storage, compliance packages | `packages/*` | §4, §6.3, §6.6, §9.4 | migrations apply; lint/gate unit tests cover every G-rule with fixtures |
| **A2 analytics** | analytics-service + upstream client + scoring + cron cache | `services/analytics-service` | §5 | endpoints return normalized shapes against recorded upstream fixtures |
| **A3 llm** | llm-service: Claude client, 4 prompts, JSON validation+repair loop, lint integration | `services/llm-service` | §6 | golden-set eval: 20 sample generations, 100% schema-valid, 0 lint escapes on banned-phrase fixtures |
| **A4 media** | media-service: provider adapters (fetch live docs), prompt builder, webhooks+poll fallback, MinIO streaming | `services/media-service` | §7 | mock-provider e2e: job → webhook → asset stored; real-provider smoke test behind env flag |
| **A5 render** | render-worker ffmpeg chain + optional ElevenLabs VO mix | `services/render-worker` | §8 | sample raw.mp4 → final.mp4 with correct duration (÷1.1), metadata preserved |
| **A6 publish** | publish-service: PostBridge client (fetch live docs), caption composer, gate wiring | `services/publish-service` | §9 | gate blocks every bad fixture; happy path schedules against PostBridge sandbox/mock |
| **A7 pipeline** | pipeline-workers state machine, idempotency, SSE events | `services/pipeline-workers`, whisper-worker | §10, §2.2 | full pipeline e2e with all externals mocked completes draft→review |
| **A8 frontend** | gateway + Next.js app per design direction | `apps/*` | §11 | wizard creates campaign; timeline live-updates; lint/gate reports render; Lighthouse ≥ 90 |
| **A9 QA/red-team** | Adversarial pass: try to get a fake-testimonial script past the linter, an unlabeled asset past the gate, a single-creator corpus past G4 | test suites across repo | §1 | every attack blocked; report committed to `docs/redteam.md` |

Escalation rule: any agent needing to weaken a guardrail, change a fixed tech choice, or exceed provider budget **stops and asks the human**.

---

## 13. PHASED BUILD PLAN & ACCEPTANCE TESTS

**Phase 1 — Skeleton (A0, A1):** monorepo, compose stack up, migrations, compliance package with full test coverage.
✅ Accept: `pnpm test` green; `docker compose up` healthy; `curl gateway/health` 200.

**Phase 2 — Data in (A2, A7-partial):** analytics endpoints + corpus registration + whisper-worker transcription.
✅ Accept: register 10 reference videos (≥5 creators) → transcripts stored; `<5` creators returns 422.

**Phase 3 — Brain (A3):** patterns → scripts → personas → scenes with lint loop.
✅ Accept: golden-set eval passes; a fixture demanding "I used this for 7 days" style output is rejected and regenerated clean.

**Phase 4 — Media (A4, A5):** images, video jobs, webhooks, render chain.
✅ Accept: mocked e2e produces `final/` asset with `aigc_label=true`; real smoke test generates one 10 s video end-to-end.

**Phase 5 — Ship it (A6, A7, A8):** state machine end-to-end, publish gate, full UI.
✅ Accept: one complete campaign draft→scheduled in PostBridge sandbox; gate blocks a caption without disclosure; SSE timeline updates live.

**Phase 6 — Hardening (A9, A0):** red-team pass, load test (10 concurrent campaigns), backup restore drill, uptime-kuma monitors, cost dashboard (token + provider-credit counters per campaign stored in `campaigns.config.spend`).

**Current implementation status:** Phases 1-6 are implemented in deterministic/key-gated mode. Provider adapters are wired for Anthropic, WinningHunter, ElevenLabs, fal.ai, Higgsfield, and PostBridge; all provider calls remain server-side and require owner credentials before live execution. The remaining acceptance items that cannot run locally are live provider smoke tests and VPS deployment using real credentials.

---

## 14. ENVIRONMENT VARIABLES (`.env.example`)

```bash
# Core
NODE_ENV=production
APP_URL=https://app.yourdomain.com
API_URL=https://api.yourdomain.com
INTERNAL_API_KEY=change-me-64-hex
SESSION_SECRET=change-me-64-hex

# Postgres / Redis / MinIO
POSTGRES_PASSWORD=...
DATABASE_URL=postgres://adforge:${POSTGRES_PASSWORD}@postgres:5432/adforge
REDIS_URL=redis://redis:6379
MINIO_ROOT_USER=adforge
MINIO_ROOT_PASSWORD=...
S3_ENDPOINT=http://minio:9000

# Upstream analytics
ANALYTICS_UPSTREAM=winninghunter
WH_API_KEY=...
WH_BASE_URL=https://app.winninghunter.com

# LLM
ANTHROPIC_API_KEY=...
ANTHROPIC_MODEL=
ANTHROPIC_MESSAGES_MODEL=
ANTHROPIC_MAX_TOKENS=4096
ANTHROPIC_TEMPERATURE=0.2
LLM_MODEL_CREATIVE=claude-sonnet-4-6
LLM_MODEL_STRUCTURED=claude-haiku-4-5-20251001

# STT / TTS
STT_PROVIDER=whisper            # whisper | elevenlabs_scribe
WHISPER_MODEL=small
ELEVENLABS_API_KEY=...          # Scribe STT + optional TTS voiceovers

# Media
VIDEO_PROVIDER=higgsfield       # higgsfield | seedance
HF_CREDENTIALS=...
FAL_KEY=...                     # if seedance-via-fal
IMAGE_PROVIDER=higgsfield_soul  # higgsfield_soul | fal_flux
MEDIA_WEBHOOK_SECRET=change-me

# Render
RENDER_SPEED=1.1
RENDER_GRAIN=12
RENDER_SHARPEN=0.4

# Publishing
POSTBRIDGE_API_KEY=...
POSTBRIDGE_BASE_URL=https://api.post-bridge.com
```

---

## 15. RUNTIME COMPLIANCE CHECKLIST (surface on /settings)

- [ ] Product has ≥1 substantiated claim before scripts can generate (G5)
- [ ] Corpus has ≥5 distinct creators before patterns run (G4)
- [ ] All scripts show LINT: PASSED and human approval (G1/G5)
- [ ] All generated assets carry `aigc_label=true` (G2)
- [ ] All captions contain AI disclosure; post_type is commercial (G2/G6)
- [ ] Render chain unchanged from §8 — no metadata stripping (G3)
- [ ] TikTok account settings: AIGC label toggle ON; branded-content toggle used for product promos

**Operator note:** this system produces *advertising creative*. Platform policies and advertising law evolve; re-verify TikTok's AIGC and Shop policies and FTC guidance quarterly. Nothing in this document is legal advice.

---

*End of master build guide. Current repo state is ready for owner credentials, live provider smoke tests, and VPS deployment.*
