# community-partner-verification-reporting-portal

A community partner verification and change reporting API and staff review console for public-benefit agencies, with a separate consent page for benefit recipients.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — build and run the API server (managed workflow on port 8080)
- `pnpm --filter @workspace/partner-change-reporting run dev` — run the web frontend (managed workflow on port 22930)
- `pnpm --filter @workspace/api-server run db:migrate:platform-health` — migrate a separate central operations database; requires `PLATFORM_HEALTH_MODE=central` and `PLATFORM_HEALTH_DATABASE_URL`
- `pnpm run typecheck` — full workspace TypeScript check
- `pnpm test` — run backend, policy rule, Express, and static page tests against in-memory PGlite
- `pnpm run build` — typecheck and build both the API server (`artifacts/api-server/dist/index.mjs`) and static web bundle (`artifacts/partner-change-reporting/dist/public`) without requiring Replit-only env vars
- `NODE_ENV=production PORT=8080 pnpm run start` — run the production server on `0.0.0.0:$PORT`, serving API routes and the built static frontend
- Agency mode uses `NEON_DATABASE_URL` (or `DATABASE_URL` fallback) and `OWNER_SETUP_CODE`; `AUDIT_CHECKPOINT_SIGNING_KEY` is optional for signed audit checkpoints.
- Central health mode uses `PLATFORM_HEALTH_MODE=central`, a separate `PLATFORM_HEALTH_DATABASE_URL`, and the one-time `PLATFORM_HEALTH_OWNER_SETUP_CODE`. Never point the central database setting at an agency database.
- Optional central export uses standard OTLP HTTP metrics: set `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT` to an HTTPS `/v1/metrics` endpoint and provide `PLATFORM_HEALTH_OTLP_RETENTION_MONTHS` plus `PLATFORM_HEALTH_OTLP_RETENTION_POLICY_REFERENCE`. Configure the receiving system to enforce that approved retention period; this service cannot delete data already sent to it. If authentication headers are needed, store `OTEL_EXPORTER_OTLP_METRICS_HEADERS` in Secrets. Export stays disabled until its endpoint and retention parameters are configured and includes platform-wide aggregates only, without deployment or program labels.
- An agency exporter uses `PLATFORM_HEALTH_DEPLOYMENT_ID`, `PLATFORM_HEALTH_INGEST_URL`, `PLATFORM_HEALTH_INGEST_TOKEN`, and `PLATFORM_HEALTH_PERIOD_KEYS_JSON`. Exported checks contain no user paths or case identifiers. Do not configure a program period until its deployment-specific retention schedule is recorded centrally.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5, `pg` (node-postgres), `canonicalize`, Pino
- Frontend: React, TypeScript, and Vite 6 (`artifacts/partner-change-reporting/src/` and `public/consent.html`)
- Database: Standard PostgreSQL via `pg.Pool` (tested locally with `@electric-sql/pglite`)

## Where things live

- `artifacts/api-server/src/app.ts` — Express app factory (`createApp`), middleware, client IP resolution, and error handling
- `artifacts/api-server/src/partner-api.js` — Neon query adapter and request dispatcher to domain routes
- `artifacts/api-server/src/partner-reporting/` — policy rules, RFC 9421 / RFC 8785 partner signature verification, staff accounts, person consent, monthly results, audit log, OpenAPI 3.1 spec, and SQL schema
- `artifacts/api-server/test/` — automated test suite covering API routes, signatures, consent, staff accounts, audit log, Express integration, and static page checks
- `artifacts/partner-change-reporting/index.html` — staff review console and public API reference
- `artifacts/partner-change-reporting/src/` — React staff console, API client, and page components
- `artifacts/partner-change-reporting/public/consent.html` — benefit recipient consent management page
- `artifacts/api-server/src/platform-health/` — isolated central health API, deployment-specific retention parameters, and agency exporter

## Architecture decisions

- **No browser partner tester or exposed demo signing keys**: Partners submit signed reports via the RFC 9421 / RFC 8785 API; the public `/v1/demo/credentials` endpoint and browser-side signing form were intentionally removed.
- **Standalone web artifact only**: The Canvas mockup sandbox was removed so only the production web artifact (`artifacts/partner-change-reporting`) and API server (`artifacts/api-server`) exist in the workspace.
- **Proxy-aware rate limiting**: Client IP for rate limiting prefers `cf-connecting-ip`, then the rightmost `x-forwarded-for` entry, then the socket remote address, so spoofed leftmost headers cannot bypass limits.
- **Anti-framing headers**: Non-framing security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`) are sent in all modes; clickjacking headers (`X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`) are enabled on preview/production serving without blocking Replit's embedded dev preview.
