# Partner Portal JAWN (`partner-portal-jawn`, GitHub `Nash0984/partner-change-reporting` until the owner renames it)

## Project Memory & Handoff Context

- **Canonical project memory**: Always consult [`.agents/memory/MEMORY.md`](.agents/memory/MEMORY.md) and the linked topic files in `.agents/memory/` before making architectural, policy, or infrastructure decisions.
- **Recent session handoffs**: Root files `handoff-partner-portal-jawn.md` and `handoff-password-minimum-length.md` capture point-in-time operational context from prior sessions (Railway, Neon, Cloudflare, SonarCloud, and recent PRs). For current hosting, go by the Deploy section of `README.md`.

## Core Architecture & Policy Rules

- **Industry standards first**: Follow industry best practices (OWASP, NIST, WCAG/USWDS accessibility, TypeScript/Node/Express/React security and engineering standards) at all times. If a repo-local convention or prior handoff note conflicts with industry standards, follow industry standards and flag the discrepancy.
- **Product identity**: `partner-portal-jawn` (production at `verify.appliedpolicysystems.com`; retired name `cpvp` is not used for new work). Preserve the existing `partner-change-reporting/audit-log/` signing prefix in `audit-log.js` so existing checkpoints remain verifiable.
- **Pre-customer status**: Every case is sample data; no real customer PII or FTI is handled now. Rotate the 7 sample partner keys before onboarding the first real partner.
- **Agency scope**: Select agency scope (`AGENCY_KEY`) strictly from trusted server configuration, never from the request hostname.
- **Partner-reporting rules vs. Z3**: Keep partner-reporting rules in deterministic code and database checks, never live Z3.
- **Staff second factor**: All `/v1/staff` and platform routes require a verified second factor (TOTP, backup code, or passkey with user verification). The 8-character default password minimum depends on this control.
- **Staff fact entry**: Rule schemas should drive labeled staff form fields; never ask staff to enter raw JSON.
- **Database & migrations**: Treat hosted databases (Neon / Railway Postgres) as read-only unless the owner explicitly authorizes writes or migrations. On Railway, migrations run via `migrate-deploy.mjs` in the pre-deploy step. On Render's free plan, which has no pre-deploy step, the server applies them at startup (`RUN_MIGRATIONS_AT_STARTUP=true`). Restart the API service after migrating a database by hand so Better Auth reloads its schema state.
- **Database timers**: The free Neon database behind the Render copy must be able to sleep. Do not add timers, health checks or polling that query the database every few minutes.

## Development & Verification

- **Runtime**: Node `26` (`.node-version`, `package.json` `engines.node >=26 <27`) and `pnpm@10.26.1`.
- **Commands**:
  - `pnpm install --frozen-lockfile`
  - `pnpm run build`
  - `pnpm run typecheck`
  - `pnpm run lint`
  - `pnpm test`
  - `pnpm run test:videos`
- **PR workflow**: Work on a feature branch and open a PR for review; do not merge PRs directly (the owner merges). Run typecheck, lint, and tests before pushing and include exact counts in the PR description.

## Pinned Libraries (for Context7 MCP Lookups)

When querying documentation with Context7 (`resolve-library-id` / `query-docs`), pass the pinned versions below:

- `better-auth` (`1.7.30`), `@better-auth/passkey` (`1.7.30`), `@better-auth/sso` (`1.7.30`)
- `express` (`^5.3.0`)
- `pg` (`^8.23.1`), `@electric-sql/pglite` (`0.5.10`)
- `z3-solver` (`^5.5.0`)
- `@uswds/uswds` (`3.14.0`)
- `vite` (`6.4.6`)
