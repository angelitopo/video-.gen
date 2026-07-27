# ADFORGE Video Creation Pipeline Code Bundle

This folder contains the code that creates, stores, previews, downloads, and gates generated video assets.

No provider credentials or `.env` secrets are included.

## Main Runtime Flow

1. Owner creates and launches a campaign from the frontend.
   - `apps/frontend/app/campaigns/new/NewCampaignForm.tsx`
   - `apps/frontend/app/api/campaigns/route.ts`
   - `apps/frontend/app/api/campaigns/[id]/route.ts`
   - `apps/gateway/src/app.ts`
   - `apps/gateway/src/pipelineLauncher.ts`

2. Gateway validates the campaign and enqueues the live pipeline.
   - `apps/gateway/src/app.ts`
   - `apps/gateway/src/postgresCampaignRepository.ts`
   - `packages/shared-types/src/index.ts`
   - `packages/queue/src/index.ts`

3. BullMQ workers advance the campaign through the backend steps.
   - `services/pipeline-workers/src/stateMachine.ts`
   - `services/pipeline-workers/src/bullmqRuntime.ts`
   - `services/pipeline-workers/src/postgresRecorder.ts`
   - `services/pipeline-workers/src/workerRunner.ts`

4. LLM service creates scripts, personas, and scene plans.
   - `services/llm-service/src/app.ts`
   - `services/llm-service/src/provider.ts`
   - `services/llm-service/src/prompts/scripts.system.md`

5. Media service calls the video provider.
   - `services/media-service/src/server.ts`
   - `services/media-service/src/providers.ts`
   - `services/media-service/src/promptBuilder.ts`

6. The active provider is Seedance through fal.ai when `VIDEO_PROVIDER=seedance` and `FAL_KEY` is set.
   - Submit endpoint: `https://queue.fal.run/fal-ai/bytedance/seedance/v1/lite/text-to-video`
   - The provider stores fal's returned `status_url` and `response_url`.
   - It polls until the raw video URL is available.
   - Regression coverage is in `services/media-service/src/providers.test.ts`.

7. Pipeline workers download the generated video and store it in MinIO.
   - `services/pipeline-workers/src/bullmqRuntime.ts`
   - `packages/storage/src/index.ts`
   - Final key shape: `<campaignId>/final/ad.mp4`
   - Bucket: `final`

8. Recorder writes the final asset to Postgres and stops at owner review.
   - `services/pipeline-workers/src/postgresRecorder.ts`
   - Campaign status becomes `review`.
   - No `publish.schedule` job is auto-enqueued.
   - Asset metadata includes:
     - `mocked: false`
     - `downloadable: true`
     - `readyForOwnerReview: true`

9. Frontend exposes all campaign assets in the Campaigns page and campaign detail page.
   - `apps/frontend/app/campaigns/page.tsx`
   - `apps/frontend/app/campaigns/[id]/page.tsx`
   - `apps/frontend/app/AssetPreview.tsx`
   - `apps/frontend/app/AssetDownloadButton.tsx`
   - `apps/frontend/app/assetPreviewModel.ts`

10. Gateway streams stored MP4s for preview and download.
    - `apps/gateway/src/app.ts`
    - Preview route: `GET /api/assets/:id/preview`
    - Download route: `GET /api/assets/:id/download`
    - Preview supports `Range` headers for browser video playback and seeking.
    - Preview uses `Content-Disposition: inline`.
    - Download uses `Content-Disposition: attachment`.

## Key Test Files

- `services/media-service/src/providers.test.ts`
- `services/media-service/src/server.test.ts`
- `services/media-service/src/promptBuilder.test.ts`
- `services/pipeline-workers/src/bullmqRuntime.test.ts`
- `services/pipeline-workers/src/workerRunner.test.ts`
- `packages/queue/src/index.test.ts`
- `packages/storage/src/index.test.ts`
- `apps/gateway/src/app.test.ts`
- `apps/frontend/app/assetPreviewModel.test.ts`

## Important Environment Variables

These are documented but not included with real values:

- `FAL_KEY`
- `VIDEO_PROVIDER=seedance`
- `IMAGE_PROVIDER=fal_flux`
- `DATABASE_URL`
- `REDIS_URL`
- `S3_ENDPOINT`
- `MINIO_ROOT_USER`
- `MINIO_ROOT_PASSWORD`
- `OWNER_EMAIL`
- `OWNER_PASSWORD_HASH`
- `SESSION_SECRET`
- `COOKIE_SECURE`

See:

- `env.example`
- `docs/provider-credentials.md`
- `infra/docker-compose.yml`
- `infra/docker-compose.vps.yml`

## Current Owner Review Behavior

The generated video is intentionally not published automatically.

Expected successful state:

- Campaign status: `review`
- At least one `final_video` asset exists.
- Publication count remains `0`.
- Owner can preview in the frontend.
- Owner can download the MP4 before publishing.

## TDD Commands

Run from the repo root:

```bash
pnpm --filter @adforge/media-service test
pnpm --filter @adforge/pipeline-workers test
pnpm --filter @adforge/storage test
pnpm --filter @adforge/queue test
pnpm --filter @adforge/gateway test
pnpm --filter @adforge/frontend test
pnpm --filter @adforge/frontend build
```

## Deployment Note

When running Compose on the VPS, use the explicit env file so MinIO and workers share the same credentials:

```bash
cd /opt/adforge
env -u MINIO_ROOT_PASSWORD -u MINIO_ROOT_USER docker compose --env-file /opt/adforge/.env -p adforge -f infra/docker-compose.yml -f infra/docker-compose.vps.yml up -d
```
