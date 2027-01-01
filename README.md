# partner-portal-jawn

A benefits verification and reporting portal. Community partners report a person's work activity or exemption, signed by their own computer system or typed on a form after they sign in. Caseworkers review them against SNAP and Medicaid rules, and residents choose which partners may report on them.

The product has no live customers yet. Every case in the application is sample data.

## What it does today

- **Partner reports.** Partner organizations (employers, training providers, volunteer sites, case managers) submit work-activity certifications and exemption claims to a signed HTTP API (`/v1/activity-certifications`, `/v1/exemption-claims`). Each request carries an RFC 9421 Ed25519 signature with a body digest and a single-use nonce, and a partner holds up to 5 active keys. The OpenAPI document is served at `/openapi.json`.
- **Caseworker review.** Staff work a review queue, accept or refuse reports, record monthly SNAP and Medicaid work-requirement results, keep a ledger of case changes, and track program closure dates.
- **Consent.** A person signs in with a staff-issued code and grants or revokes consent for each partner. A partner can report only on people who consented to it.
- **A person's own case.** After signing in, a person sees what they have to answer and the last day to answer it, how to answer, what the agency counted each month, and their right to a hearing. Staff record each notice that went out. Medicaid's last day comes from the shared rules and SNAP's from the notice, and with no recorded notice the page gives no date. The demonstration agency shows a made-up example case.
- **Notices and correspondence.** The service sends SMS and email through Telnyx and physical letters through Lob, records delivery webhooks, and files inbound email replies against the one case that owns the sender address.
- **Eligibility screening.** A catalog of 42 programs (federal benefits, tax credits, and Philadelphia and PECO local benefits) is screened with a Z3 solver rule engine. Figures come from one named release of `Nash0984/rules-jawn`, copied into `artifacts/api-server/src/eligibility/shared-rules` by `scripts/pull-shared-rules.mjs` and read by the date of the case. A date or place the release does not cover goes to staff review, and every determination records the release and the rules it read. The few figures the shared rules lack are typed in `figures-missing-from-shared-rules.js`. Staff can resolve conflicts between agency, partner and applicant facts, and the public Apply pages (`/apply`, or `/apply/SNAP` for one program) collect applications. They ask one question per screen, only the questions the checked programs read, and show each result with its reason and next step (`applyQuestions.ts` holds which question shows when). A SNAP application whose answers show the household is entitled to expedited service (7 CFR 273.2(i)) is flagged to the applicant and to SNAP staff with the day benefits are due. The form asks about migrant or seasonal farm work and which utility bills the household pays, and takes the utility allowance from the shared rules. Where they have no amount, or a question was left blank and could change the answer, staff see what to check. With `DEMONSTRATION_AGENCY=true` and no `AGENCY_KEY`, visitors can try `/apply` with a made-up agency, Alder Valley Demonstration Benefits Agency. It covers 6 federal programs, is labeled as a demonstration, asks for no name or signature, and saves nothing.
- **VITA tax preparation.** Staff prepare returns, calculate them from approved rule packages, review quality, and generate Form 1040 and Maryland 502 XML. That XML is preview-level and is not validated as filing-ready. Closing a site's filing season removes that year's return data.
- **Front page.** `/` is a page for visitors: what the portal checks, sharing choices, the partner pages and staff sign-in. It never opens the owner setup page. Visitors download only these pages; staff pages load when opened.
- **Staff accounts and audit.** Sign-in uses Better Auth: email and password (8 characters or more by default; the platform owner can set 6 to 64 in the admin pages), passkeys, magic links and agency SSO. The first account created becomes the platform owner. An audit log writes daily Ed25519-signed checkpoints.
- **Staff pages.** The menu puts the work first: reports to review, applications, then one case at a time. A case number is typed once, and every page about that case opens from its tabs: hours and notices, eligibility, renewal, mail, SNAP changes, sharing. A report opens with its facts, what approving it changes, and the decision on one screen, and saving opens the next one. Free tax help shows each return's next step. Rules and citations sit under "Reason and rule", and no page shows raw JSON except the closed box for developers on the tax rules page.
- **Required second factor.** The 8 character password minimum is paired with a second factor on every staff sign-in, which is the condition NIST SP 800-63B-4 sets for a minimum below 15. The server refuses any `/v1/staff` or platform route to a session that has not passed one: an authenticator app code (TOTP) or a single-use backup code, both from Better Auth's two-factor plugin, or a passkey sign-in with user verification required. A password, an email link or agency SSO alone reaches only sign-out, the session status and enrollment. Staff with no second factor see a setup screen on their next sign-in (the QR code is drawn in the browser, so no outside service sees the key). Setup offers a passkey first, the strongest option because it cannot be phished, then an authenticator app. The Sign-in security page adds a passkey and makes new backup codes. The platform owner can reset another staff member's second factor from the platform accounts page; each reset is audit-logged.
- **Agencies and health.** Each deployment serves one agency scope (`AGENCY_KEY`) and Postgres row-level security keeps agencies apart. A platform health area tracks deployments, alerts and retention.

## Layout

| Path | Contents |
| --- | --- |
| `artifacts/api-server` | Express API, partner signature checks, rules engines, migrations and API tests |
| `artifacts/partner-portal-jawn` | React and Vite web app (USWDS) for staff, people and developers |
| `artifacts/mobile` | Expo app for residents, partners and staff |
| `lib/design-tokens` | Shared themes |
| `docs/videos` | Scripts that record the three walkthrough videos against a staging service |

## Run it

Needs Node 26 and pnpm 10.

```
pnpm install
cp .env.example .env     # set a database URL and BETTER_AUTH_SECRET (32+ characters)
pnpm run build
pnpm start
pnpm test
pnpm run lint
```

## Mobile preview

The Expo app runs with the standard Expo CLI. Set `EXPO_PUBLIC_API_BASE_URL` in `artifacts/mobile/.env` to the
HTTP or HTTPS API origin your device can reach. This value is included in the
app bundle, so do not put credentials or secrets in it. Then run this command
from the repository root:

```
pnpm --filter @workspace/mobile run dev:portable
```

Expo Go can scan the development QR code. A physical phone and the API must be
reachable on the network; the default `localhost:8080` address is for local
simulators. To make a portable static Expo build, set both
`MOBILE_DEPLOYMENT_URL` (the origin serving the built app) and
`EXPO_PUBLIC_API_BASE_URL` (the API origin), then run
`pnpm --filter @workspace/mobile run build`. Serve the result with
`pnpm --filter @workspace/mobile run serve`. The static build reads both values
from the build process environment; the API origin is public client
configuration and must not contain credentials.

Better Auth is cached per process, so restart the API service after migrating a database while the service is running.

`/api/healthz` is the host's health check. It returns 503 until the database schema is ready, then reports on the running process without querying the database again. `/v1/health` checks the database live.

`pnpm --filter @workspace/api-server run db:migrate` applies the schema migrations to a development database. Hosted databases are migrated as described under Deploy.

## Deploy

The `Dockerfile` builds the API and the web app into one image. Both hosts use `/api/healthz` as the health check.

| Host | Settings file | Database | When migrations run |
| --- | --- | --- | --- |
| Railway (production) | `railway.json` | Railway Postgres | In the pre-deploy step |
| Render, free plan (suspended, the way back) | `render.yaml` | Neon, free plan, Postgres 18 | At startup, before the server accepts requests (`RUN_MIGRATIONS_AT_STARTUP=true`) |

**Where production runs.** Since December 26, 2026, Railway serves https://verify.appliedpolicysystems.com with its own Railway Postgres. The copy on Render is suspended and keeps an empty Neon database. It can be resumed as the way back, so `render.yaml` stays.

**Planned move.** Google Cloud is the chosen next host. It has not been tried there yet; see [deploy/google-cloud/README.md](deploy/google-cloud/README.md).

**Database address.** The app uses the first of `RAILWAY_DATABASE_URL`, `NEON_DATABASE_URL` and `DATABASE_URL` that is set. The login user must be able to create roles and bypass row-level security. On Neon, use a role made in the Neon console or API and the direct address, not the pooled one.

**Free plan limits of the Render copy.** Once resumed, Render stops the service after 15 minutes without a request, and the next visit waits about a minute while it starts. Neon stops the database after 5 idle minutes and allows 100 compute hours a month. Nothing in the app queries the database on a short timer, so an idle portal uses neither.
