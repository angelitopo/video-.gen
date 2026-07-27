FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY services/pipeline-workers/package.json services/pipeline-workers/package.json
COPY packages/compliance/package.json packages/compliance/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/queue/package.json packages/queue/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY packages/storage/package.json packages/storage/package.json
RUN pnpm install --frozen-lockfile
FROM deps AS build
COPY services/pipeline-workers services/pipeline-workers
COPY packages/compliance packages/compliance
COPY packages/db packages/db
COPY packages/queue packages/queue
COPY packages/shared-types packages/shared-types
COPY packages/storage packages/storage
RUN pnpm --filter @adforge/pipeline-workers... build
FROM base AS runner
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=deps /app/services/pipeline-workers/node_modules /app/services/pipeline-workers/node_modules
COPY --from=build /app/packages /app/packages
COPY --from=build /app/services/pipeline-workers/dist /app/services/pipeline-workers/dist
WORKDIR /app/services/pipeline-workers
CMD ["node", "dist/index.js"]
