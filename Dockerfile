# Stage 1: Install web/API workspace dependencies and build API + frontend
FROM node:24-slim AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.26.1 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.json tsconfig.base.json ./
COPY artifacts/api-server/package.json artifacts/api-server/tsconfig.json ./artifacts/api-server/
COPY artifacts/partner-change-reporting/package.json ./artifacts/partner-change-reporting/
COPY artifacts/mobile/package.json ./artifacts/mobile/
COPY lib/design-tokens/package.json ./lib/design-tokens/
COPY scripts/package.json scripts/tsconfig.json ./scripts/

RUN pnpm install --frozen-lockfile --filter . --filter @workspace/api-server... --filter @workspace/partner-change-reporting... --filter @workspace/scripts...

COPY artifacts/api-server/ ./artifacts/api-server/
COPY artifacts/partner-change-reporting/ ./artifacts/partner-change-reporting/
COPY lib/design-tokens/ ./lib/design-tokens/
COPY scripts/ ./scripts/

RUN pnpm run build

# Stage 2: Minimal production runtime
FROM node:24-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=8080

RUN corepack enable && corepack prepare pnpm@10.26.1 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY artifacts/api-server/package.json ./artifacts/api-server/
COPY artifacts/partner-change-reporting/package.json ./artifacts/partner-change-reporting/
COPY artifacts/mobile/package.json ./artifacts/mobile/
COPY lib/design-tokens/ ./lib/design-tokens/
COPY scripts/package.json ./scripts/

RUN pnpm install --frozen-lockfile --prod --filter @workspace/api-server...

COPY --from=builder /app/artifacts/api-server/dist ./artifacts/api-server/dist
COPY --from=builder /app/artifacts/partner-change-reporting/dist/public ./artifacts/partner-change-reporting/dist/public

EXPOSE 8080

CMD ["node", "--enable-source-maps", "artifacts/api-server/dist/index.mjs"]
