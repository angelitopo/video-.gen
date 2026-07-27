# Provider Credential Research

Last reviewed: 2026-07-24.

## Owner Setup Fields

| Provider | Env vars | Required for | Source |
|---|---|---|---|
| Anthropic Claude | `ANTHROPIC_API_KEY`, optional `ANTHROPIC_MODEL`/`ANTHROPIC_MESSAGES_MODEL` | Pattern extraction, scripts, personas, scene plans | https://platform.claude.com/docs/en/manage-claude/authentication |
| WinningHunter | `WH_API_KEY`, `WH_BASE_URL` | TikTok Shop products, creators, videos, corpus discovery | https://app.winninghunter.com/docs/api |
| ElevenLabs | `ELEVENLABS_API_KEY` | Optional Scribe STT and optional TTS voiceover | https://elevenlabs.io/docs/api-reference/authentication |
| fal.ai | `FAL_KEY` | Seedance/fal video queue, FLUX image fallback | https://fal.ai/docs/documentation/model-apis/inference/queue |
| Higgsfield | `HF_CREDENTIALS` | Higgsfield video/image provider | https://github.com/higgsfield-ai/higgsfield-js |
| PostBridge | `POSTBRIDGE_API_KEY`, optional `POSTBRIDGE_BASE_URL` | Scheduling after publish gate passes | https://api.post-bridge.com/reference |
| Internal runtime | `INTERNAL_API_KEY`, `SESSION_SECRET`, `MEDIA_WEBHOOK_SECRET` | Service auth, sessions, webhooks | Local architecture |
| DB/storage | `POSTGRES_PASSWORD`, `DATABASE_URL`, `REDIS_URL`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`, `S3_ENDPOINT` | Persistence, queues, artifacts | Local architecture |

## Notes

### Anthropic

Claude API auth supports API keys. Direct HTTP requests use `x-api-key` plus the `anthropic-version` header; SDKs can read `ANTHROPIC_API_KEY` from the environment. Messages API endpoint is `POST /v1/messages`.

Implementation status: `services/llm-service/src/provider.ts` now selects deterministic generation without a key and switches to Anthropic Messages when `ANTHROPIC_API_KEY` is present. It supports injected fetch tests, `ANTHROPIC_MODEL`, `ANTHROPIC_MESSAGES_MODEL`, `LLM_MODEL_CREATIVE`, `ANTHROPIC_MAX_TOKENS`, `ANTHROPIC_TEMPERATURE`, and `ANTHROPIC_VERSION`.

### WinningHunter

WinningHunter documents API key auth with `X-API-Key` preferred, `Authorization: Bearer` supported, and `?api_key=` as fallback. Programmatic routes use `/api/v1/...`; TikTok Shop product/video/creator surfaces are under `/api/v1/tiktok-shop/*`. API access is plan-gated and metered.

Implementation status: `services/analytics-service/src/upstream.ts` now uses a WinningHunter adapter when `WH_API_KEY` and `WH_BASE_URL` are configured, with flexible response normalization and deterministic fallback when credentials are absent.

### ElevenLabs

REST API requests use `xi-api-key`. Speech-to-text endpoint is `POST /v1/speech-to-text` with multipart form data and `model_id` such as `scribe_v2`. Realtime Scribe browser usage should receive a server-minted single-use token, not the raw API key.

Implementation status: `services/whisper-worker/elevenlabs_provider.py` builds Scribe STT and TTS requests with `xi-api-key`, injectable HTTP, dry-run request construction, and local Whisper fallback when `ELEVENLABS_API_KEY` is absent.

### fal.ai

fal recommends queue-based asynchronous inference for long-running media jobs. Submissions can include `webhook_url`; completed webhooks include request IDs and payload/status. Webhook verification uses fal headers and JWKS at `https://rest.fal.ai/.well-known/jwks.json`.

Implementation status: `services/media-service/src/providers.ts` now includes fal queue-backed video/image provider factories using `FAL_KEY`, with deterministic fallback when keys are absent.

### Higgsfield

Public SDK repositories document server-side credentials. The JavaScript SDK prefers `HF_CREDENTIALS`; Python docs also mention key/secret credential forms. Keep direct REST paths behind `VideoProvider`/`ImageProvider` adapters until enabling real provider calls.

Implementation status: `services/media-service/src/providers.ts` now includes Higgsfield image/video provider factories using `HF_CREDENTIALS`, shaped behind the provider boundary with deterministic fallback when keys are absent.

### PostBridge

The public API reference documents Bearer-token auth. The researched scheduling flow is social accounts lookup, media upload URL creation, file upload, then post creation with caption, schedule time, media, and social accounts. Confirm exact request schema in the live reference before enabling real schedules.

Implementation status: `services/publish-service/src/postbridge.ts` now creates media and scheduled post requests with Bearer auth. `/publications/:id/schedule` stays compliance-gated and returns readiness data without credentials, or schedules through PostBridge when `POSTBRIDGE_API_KEY`, media URL, and social account IDs are present.

### TikTok Disclosure

TikTok requires/encourages labeling realistic AI-generated images, audio, and video. Disclosure can be in post text, hashtag/sticker/context, or platform AI-generated content setting. TikTok may also auto-label content with C2PA Content Credentials.

## Implementation Boundary

No provider credential should be exposed to the browser. The owner settings page lists required env vars only; backend status endpoints return configured/missing metadata and never secret values.
