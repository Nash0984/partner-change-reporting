# active-memory handoff: partner-portal-jawn owner-editable minimum password length

> **Hosting update, December 26, 2026.** Production runs on Railway with its own Railway Postgres. A copy on Render's free plan, with an empty Neon database, stays up as the way back. Where this file says where the portal or its database runs, or how migrations are applied, go by the Deploy section of `README.md` instead.

**Handoff #1** · 2026-12-19 · Lineage: #1 (2026-12-19): built, merged and deployed the owner-editable minimum password length (PRs #48 and #49), applied migration 0025 to production and staging, restarted both services.

## 0. Instructions for Claude (read first)

You are continuing work from a previous chat. That chat is gone; this file is the complete context and the source of truth.

1. Read this whole file before replying.
2. Follow sections 3 (Style), 4 (Hard rules) and 5 (Corrections) in every reply, for the rest of this chat. They override your defaults.
3. Use the values in section 8 exactly. Never round, re-estimate, or "correct" them.
4. Do not suggest anything listed in section 7 (Changed / rejected) again unless the user brings it up.
5. Code word: None active. If the user types /amcodeword, start every reply with the phrase they choose (default "Yes Boss!").
6. Your first reply: at most 5 lines covering the goal, the current state, and the next step (section 11). Mention any files from section 13 that were not attached. Ask the questions in section 12 if there are any. End with "Ready to continue with <next step>?" Then wait for the user's go.

## 1. Mission
- **Goal:** Part B of Graham's 2026-12-19 decision: the minimum password length is 8 in every JAWN product, and the platform owner can change it in the admin UI. Setting `password_minimum_length`, integer, default 8, range 6 to 64, hard floor 6 enforced on the server.
- **Done looks like:** Owner changes the minimum from the admin page, each change is audit-logged, new or changed passwords obey it, existing users are never locked out, sign-up forms show the live value.
- **Why it matters / context:** Repo `Nash0984/partner-change-reporting` (product partner-portal-jawn). Part A (lowering the fixed minimum to 8) was PR #47, already merged.

## 2. About the user (as relevant to this work)
- Graham O'Neill, owner of the product, merges PRs, approves migrations and restarts. Works through Railway, Neon, GitHub, SonarCloud, Gitar.
- Product is pre-customer: no real client cases, existing cases are demonstrations.

## 3. Style & communication
- **Language:** English.
- **Tone:** Direct. Answer first, short sentences, numbers and names, no dashes, end on the result.
- **Reply length:** Short. At most about 150 words for chat replies. Findings lists under 300 words.
- **Formatting:** Lists for parallel items. No headers in short replies. No closing offers or recaps.
- **Working style:** Ask clarifying questions before detailed answers. When an answer is needed from Graham, ask plainly so the session shows as waiting on him.
- **Avoid:** Dashes, "I" as subject, announcing actions, banned words (significant, robust, comprehensive, leverage, scoped, precisely, buildable).

## 4. Hard rules (word for word)
1. "Never merge."
2. "No secrets in code, logs or chat."
3. Do not apply migrations to any hosted database or restart Railway services without Graham's approval (he approved 0025 and the two restarts below).
4. "If your context gets long, write a handoff and tell him to start a fresh session instead of being cut off."
5. Repo memory (`.agents/memory/MEMORY.md`): read it first. Neon is read-only unless the owner authorizes writes. Agency scope comes from the server `AGENCY_KEY`, never from the request hostname.
6. Run API tests, web tests and `pnpm run lint` before pushing; give the counts in the PR.

## 5. Corrections log
| # | Claude did | The user wanted |
|---|---|---|
| 1 | Asked what "improve the migration" meant | "It was a typo." No migration change. |
| 2 | Offered restart of all services | "API service only" for production; staging restart requested separately later. |

## 6. Decisions
| Decision | Why |
|---|---|
| Setting stored in `platform_health_settings.password_minimum_length` plus `_updated_by` and `_updated_at` | Platform wide, single row id 1 |
| Better Auth `minPasswordLength` stays at the floor 6; live value checked in a `hooks.before` on sign-up, change, reset and set password | Better Auth reads its option once per process |
| Owner only means `is_owner` and no `agency_key` | Agency owners also have `is_owner` |
| Public read route `GET /v1/platform-health/password-policy`, owner write `PUT` same path | Sign-up forms need the value without sign-in |
| Audit entry `PLATFORM_PASSWORD_MINIMUM_LENGTH_CHANGED` with old, new, who, written in the same SQL statement as the update | Atomic, repeat of same value logs nothing |
| Policy routes use `PLATFORM_QUERY` (unscoped) | Agency runtime role cannot read the platform table |
| Migration applied by hand through Neon `run_sql_transaction` with the repo checksum | Deployed app does not run migrations at startup |

## 7. Changed / rejected
- Draft PR based on #47's branch → based on main (#47 merged first).
- Agency scoped read of the policy → unscoped `PLATFORM_QUERY` (staging returned 500).
- Owner editor shown to any `isOwner` → `isOwner` and no `agencyKey` (Gitar finding, fixed).
- Copied PGlite test setup → shared `test/pglite-query.js` (Sonar duplication).
- Graham chose "Fresh session only" over reverting the code or dropping 0025.

## 8. Data & facts (exact)
| Item | Value |
|---|---|
| Default / floor / ceiling | 8 / 6 / 64 |
| Migration id | `0025_password_minimum_length` |
| Migration checksum | `9b9a799a9cf2dc9bbf91f0259bc58c747be370e7aa0e23756ca9e0b583ec3c0b` |
| Applied migrations | 26 on production and staging |
| PR #48 | merged 2026-12-19 12:52:30 by Nash0984 (feature) |
| PR #49 | merged 2026-12-19 13:21 by Nash0984 (agency scope fix) |
| Last API tests | 241 run, 240 pass, 0 fail, 1 skipped (opt in staging cold start) |
| Last web tests | 26 pass |
| Production address | `https://verify.appliedpolicysystems.com` |
| Staging address | `https://partner-reporting-api-staging-staging.up.railway.app` |

## 9. People, terms & names
- **People:** Graham O'Neill (owner, merges, approves). Nash0984 is his GitHub login.
- **Terms & nicknames:** platform owner = `is_owner` with no `agency_key`. Staging has `AGENCY_KEY` set, production does not.
- **Names in use:** Railway project `community-partner-portal`, service `partner-portal-jawn`. Staging project `community-partner-portal-staging`, service `partner-portal-jawn-staging`. Neon project `partner-portal-jawn`: production branch `main`, database `neondb`; staging branch `recording-staging`, database `partner_reporting_fresh`. Files: `artifacts/api-server/src/partner-reporting/password-policy.js`, `better-auth.js`, `staff-accounts.js`, `src/platform-health/routes.js`, `artifacts/partner-portal-jawn/src/passwordPolicy.ts`, `pages/PlatformHealthPages.tsx`, `App.tsx`. Find resource IDs by name with the Railway and Neon tools.

## 10. Work state
| Item | Status | Version / location | Notes |
|---|---|---|---|
| Setting, hook, routes, admin page, tests | Final, merged | main via #48 | |
| Agency scope fix | Final, merged | main via #49 | Staging route returned 200 after redeploy |
| Migration 0025 | Applied | production and staging Neon | Rollback: drop the 3 columns, the check, and the 0025 row |
| Production and staging services | Restarted | Railway | Health 200 |
| Admin page save | Untested | | Needs a signed in platform owner |
| Mobile hint | Not started | `artifacts/mobile/app/account.tsx` | Shows fixed text "at least 8 characters" |
| This handoff file | Untracked, not committed | repo root | |

## 11. Next steps
1. **Next action:** Graham (platform owner on production since December 25, 2026) saves a minimum from the admin page once. Check the audit entry and the public route afterward.
2. If Graham agrees, make a draft PR so the mobile account screen reads the public policy route (fallback 8).

## 12. Open questions ⚠️
- Should the mobile account screen read the live minimum? (yes, new draft PR / leave fixed text)
- Sonar never reported on commit `6b5d236` of #48; #49 passed both Sonar instances with 0.0% duplication.

## 13. Re-attach checklist
- [ ] `.agents/memory/MEMORY.md` from the repo: read it first in the new session (in the repo, not an attachment).

---
<sub>Audit: 13/13 sections · 6 rules · 2 corrections · 12 data points · secrets removed: none found · generated by active-memory</sub>
