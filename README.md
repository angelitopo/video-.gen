# video-.gen

Extracted ADFORGE video-generation pipeline code bundle.

This repo contains the backend and frontend code paths that create, store, preview, download, and gate generated video assets before publishing.

Start here:

- [VIDEO_CREATION_PIPELINE_GUIDE.md](VIDEO_CREATION_PIPELINE_GUIDE.md)
- [FILE_MANIFEST.txt](FILE_MANIFEST.txt)

No live provider credentials or `.env` secrets are included.

## Local Setup

```bash
corepack enable
corepack prepare pnpm@9.15.4 --activate
pnpm install
cp .env.example .env
pnpm test
pnpm build
```

## Included Pipeline Areas

- Campaign creation and launch routes.
- BullMQ pipeline workers.
- Scene planning and LLM service code.
- fal.ai Seedance video provider adapter.
- MinIO storage helpers.
- Postgres asset persistence.
- Owner preview/download routes.
- Frontend campaigns/assets preview UI.
- Tests covering video provider behavior, queue payloads, storage helpers, gateway routes, and frontend preview model logic.

The complete flow is documented in [VIDEO_CREATION_PIPELINE_GUIDE.md](VIDEO_CREATION_PIPELINE_GUIDE.md).
