FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/gateway/package.json apps/gateway/package.json
COPY packages packages
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY apps/gateway apps/gateway
RUN pnpm --filter @adforge/gateway... build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=deps /app/apps/gateway/node_modules /app/apps/gateway/node_modules
COPY --from=build /app/packages /app/packages
COPY --from=build /app/apps/gateway/dist /app/apps/gateway/dist
COPY apps/gateway/package.json /app/apps/gateway/package.json
WORKDIR /app/apps/gateway
CMD ["node", "dist/server.js"]
