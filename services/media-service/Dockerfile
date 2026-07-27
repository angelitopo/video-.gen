FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY services/media-service/package.json services/media-service/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
RUN pnpm install --frozen-lockfile
FROM deps AS build
COPY services/media-service services/media-service
COPY packages/shared-types packages/shared-types
RUN pnpm --filter @adforge/media-service... build
FROM base AS runner
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=deps /app/services/media-service/node_modules /app/services/media-service/node_modules
COPY --from=build /app/services/media-service/dist /app/services/media-service/dist
WORKDIR /app/services/media-service
CMD ["node", "dist/server.js"]
