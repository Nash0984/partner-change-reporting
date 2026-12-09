# community-partner-verification-reporting-portal

A community partner verification and change reporting API and staff review console for public-benefit agencies, with a separate consent page for benefit recipients.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — build and run the API server (managed workflow on port 8080)
- `pnpm --filter @workspace/partner-change-reporting run dev` — run the web frontend (managed workflow on port 22930)
- `pnpm run typecheck` — full workspace TypeScript check
- `pnpm test` — run backend, policy rule, Express, and static page tests against in-memory PGlite
- `pnpm run build` — typecheck and build both the API server (`artifacts/api-server/dist/index.mjs`) and static web bundle (`artifacts/partner-change-reporting/dist/public`) without requiring Replit-only env vars
- `NODE_ENV=production PORT=8080 pnpm run start` — run the production server on `0.0.0.0:$PORT`, serving API routes and the built static frontend
- Required secrets: `NEON_DATABASE_URL` (or `DATABASE_URL` fallback — Neon Postgres connection string), `OWNER_SETUP_CODE` (one-time bootstrap secret for the first admin account), `AUDIT_CHECKPOINT_SIGNING_KEY` (optional Ed25519 PKCS#8 PEM private key for daily audit checkpoints)

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5, `@neondatabase/serverless`, `canonicalize`, Pino
- Frontend: Vite 6 static HTML/CSS/JS (`artifacts/partner-change-reporting/index.html` and `public/consent.html`)
- Database: Neon PostgreSQL (tested locally with `@electric-sql/pglite`)

## Where things live

- `artifacts/api-server/src/app.ts` — Express app factory (`createApp`), middleware, client IP resolution, and error handling
- `artifacts/api-server/src/partner-api.js` — Neon query adapter and request dispatcher to domain routes
- `artifacts/api-server/src/partner-reporting/` — policy rules, RFC 9421 / RFC 8785 partner signature verification, staff accounts, person consent, monthly results, audit log, OpenAPI 3.1 spec, and SQL schema
- `artifacts/api-server/test/` — automated test suite covering API routes, signatures, consent, staff accounts, audit log, Express integration, and static page checks
- `artifacts/partner-change-reporting/index.html` — staff review console and public API reference
- `artifacts/partner-change-reporting/public/consent.html` — benefit recipient consent management page

## Architecture decisions

- **No browser partner tester or exposed demo signing keys**: Partners submit signed reports via the RFC 9421 / RFC 8785 API; the public `/v1/demo/credentials` endpoint and browser-side signing form were intentionally removed.
- **Standalone web artifact only**: The Canvas mockup sandbox was removed so only the production web artifact (`artifacts/partner-change-reporting`) and API server (`artifacts/api-server`) exist in the workspace.
- **Proxy-aware rate limiting**: Client IP for rate limiting prefers `cf-connecting-ip`, then the rightmost `x-forwarded-for` entry, then the socket remote address, so spoofed leftmost headers cannot bypass limits.
- **Anti-framing headers**: Non-framing security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`) are sent in all modes; clickjacking headers (`X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`) are enabled on preview/production serving without blocking Replit's embedded dev preview.
