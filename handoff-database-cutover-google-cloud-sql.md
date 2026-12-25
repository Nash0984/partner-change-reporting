# active-memory handoff: partner-portal-jawn, second factor shipped, database move to Google Cloud SQL

**Handoff #1** · 2026-12-25 · Lineage: #1 (2026-12-25): staff second factor merged and deployed, migration 0026 applied to Neon, cutover plan to Google Cloud SQL merged, waiting on Graham to create the instance

## 0. Instructions for Claude (read first)

You are continuing work from a previous chat. That chat is gone; this file is the complete context and the source of truth.

1. Read this whole file before replying.
2. Follow sections 3 (Style), 4 (Hard rules) and 5 (Corrections) in every reply, for the rest of this chat. They override your defaults.
3. Use the values in section 8 exactly. Never round, re-estimate, or "correct" them.
4. Do not suggest anything listed in section 7 (Changed / rejected) again unless the user brings it up.
5. Code word: None active. If the user types /amcodeword, start every reply with the phrase they choose (default "Yes Boss!").
6. Your first reply: at most 5 lines covering the goal, the current state, and the next step (section 11). Mention any files from section 13 that were not attached. Ask the questions in section 12 if there are any. End with "Ready to continue with <next step>?" Then wait for the user's go.

## 1. Mission
- **Goal:** Move production of partner-portal-jawn (https://verify.appliedpolicysystems.com, repo `Nash0984/partner-change-reporting`) from the Railway Postgres to a long-term durable managed Postgres on Google Cloud SQL, as a fresh start (current data is only samples).
- **Done looks like:** Portal on Railway connects to Cloud SQL through an Auth Proxy, `/v1/health` shows connected, owner setup screen works, owner created with `OWNER_SETUP_CODE`, second factor enrolled, backup codes saved. Old database variables removed.
- **Context:** Staff second factor (TOTP, backup codes, passkey) is already built, merged and deployed. Pre-customer status, every case is sample data.

## 2. About the user (as relevant to this work)
- Graham (owner of Nash0984/partner-change-reporting). Decides policy and approves hosted changes. Prefers "third party software development best practice" over a fixed choice.
- Wants plain answers, asks what a project is when context is unclear. Budget: about $25 a month.
- Does the Google Cloud console work himself (Claude has no Google Cloud credentials).

## 3. Style & communication
- **Language:** English.
- **Tone:** Direct. Answer first, short sentences of 8 to 20 words, numbers and names.
- **Reply length:** 150 words max for chat replies (output style "terse").
- **Formatting:** No dashes, no "X, not Y", no "I" as subject, no closing offers. Lists for parallel items.
- **Working style:** Ask clarifying questions before detailed answers (user preference). When an answer from Graham is needed, ask plainly so the session shows as waiting on him. Ask approval before each hosted change.
- **Avoid:** Banned words: significant, robust, comprehensive, leverage, scoped, precisely, buildable. Keeping on re-checking merged PRs.

## 4. Hard rules (word for word)
1. "No secrets in code, logs or chat."
2. "Do NOT apply any migration to any hosted database and do NOT restart or redeploy Railway services" (original brief). Later Graham approved migration 0026 on production ("Yes"); any further hosted change needs fresh approval.
3. Never merge PRs. The owner merges. Open one draft PR per piece of work.
4. Treat hosted databases (Neon, Railway Postgres, Cloud SQL) as read-only unless the owner explicitly authorizes writes or migrations.
5. Migrations run via `migrate-deploy.mjs` before deploy, not at app startup. Restart the Railway API service after schema migrations so Better Auth reloads.
6. Follow industry standards (OWASP, NIST, WCAG/USWDS). Flag discrepancies.
7. Select tenant scope (`AGENCY_KEY`) from trusted server config, never the request hostname.
8. Partner-reporting rules stay in deterministic code and database checks, never live Z3.
9. Do not weaken pnpm `minimumReleaseAge` (1 day).
10. Run API tests, web tests and `pnpm run lint` before pushing, and put exact counts in the PR description.
11. Graham pastes the Google service account key into Railway himself, as a secret on the proxy service. Never read or echo secret values.
12. If context gets long, write a handoff and tell Graham to start a fresh session.

## 5. Corrections log
| # | Claude did | The user wanted |
|---|---|---|
| 1 | Said the second factor "comes from an authenticator app" | Graham asked who said that, it was never discussed. Passkey is also supported and preferred at enrollment |
| 2 | Picked one option rigidly | "You're not slave to do one thing or the other. Make the right decision based off third party software development best practice" |
| 3 | Said it could not do the Google Cloud setup, Graham asked "I don't get why you can't just access and do it for me" | Explained: no Google Cloud credentials in this session, so Graham creates the instance |

## 6. Decisions
| Decision | Why |
|---|---|
| Production database goes to Google Cloud SQL for PostgreSQL 17 (Enterprise, `db-g1-small`, region `us-east4`) | Graham: "Google cloud would be better"; budget about $25 a month; near Railway iad |
| Fresh start, no dump and restore | Graham: "Yes, it's only samples" |
| Cloud SQL Auth Proxy runs as its own Railway service | Keeps service account key out of the portal service |
| Role gate test before pointing the portal at it | Platform admin screens need login user `rolsuper` or `rolbypassrls` |
| Passkey offered first at enrollment, plus backup-code regeneration | Merged in follow-up PR (#54) |
| Cutover plan lives in `docs/database-cutover-google-cloud-sql.md` | Merged in PR #65 |

## 7. Changed / rejected
- Neon as production → Railway Postgres is what production actually uses today (precedence `RAILWAY_DATABASE_URL`, then `NEON_DATABASE_URL`, then `DATABASE_URL`); target is now Cloud SQL.
- Dump and restore of old data → fresh start (samples only).
- Neon query on old project returned HTTP 402 (quota exceeded).
- ❌ Merging PRs myself (owner merges).
- ❌ Migrating Neon `recording-staging` (br-winter-surf-bbctbuwg, at 0018): not done, staging database status unknown.

## 8. Data & facts (exact)
| Item | Value |
|---|---|
| Repo | `Nash0984/partner-change-reporting`, product partner-portal-jawn |
| Production URL | https://verify.appliedpolicysystems.com |
| Railway project | `community-partner-portal`, id 44a1bc5b-6f37-42fd-9f8d-adc5663ffed8 |
| Railway environment | production, 09a2026c-f998-40ea-8ef5-0d48e139c31a |
| Railway portal service | `partner-portal-jawn`, 41388531-4e12-4f60-b7f6-c3553500b67f |
| Railway Postgres service | `Postgres`, 874c0fa6-11d9-4f47-8a53-5b1bc1ec2164, 5000 MB volume, region iad |
| Portal env variable names | `RAILWAY_DATABASE_URL`, `NEON_DATABASE_URL`, `OWNER_SETUP_CODE`, `BETTER_AUTH_SECRET`, `AUDIT_CHECKPOINT_SIGNING_KEY`, `PUBLIC_ORIGIN` (values never read) |
| Neon project | `partner-portal-jawn`, polished-wave-33906205; main branch br-calm-sky-bb2k8ce0 at migration 0026 |
| Neon backup branch | `backup-before-migration-0026-2026-12-19`, br-flat-mountain-bbfvdvq3 |
| Migration 0026 checksum | 8d90197e5cf4f4e2967e951c8d0c543f549a6bd41d5ce35dcb2f2e1d6bca15b2 |
| Role gate query | `select rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname=current_user` |
| DB roles created by migrations | `agency_tenant_runtime` (nologin noinherit nobypassrls), granted to current_user `with inherit false, set true`; forced row-level security; no extensions |
| Cloud SQL target | PostgreSQL 17, Enterprise, `db-g1-small`, `us-east4`, backups + PITR + deletion protection + encrypted-only connections, database `partner_portal`, service account with Cloud SQL Client role only |
| Instance connection name format | `project:region:instance` (not yet received) |
| Production check (2026-12-25) | `/api/healthz` 200; `/v1/health` connected but `ownerConfigured:false`; `/v1/staff/owner-setup/status` `ownerExists:false, setupCodeRequired:true` |
| Test counts at PR #54 | API 258 tests, 257 pass, 0 fail, 1 skipped; web 32 pass; lint exit 0 |
| Runtime | Node 26, pnpm@10.26.1 (sandbox has Node 22: run pnpm with `--config.engine-strict=false`) |
| Better Auth versions | better-auth, @better-auth/passkey, @better-auth/sso all 1.7.30 |
| Other Railway projects | jawn-the-younger-production, qc-platform-production, tax-benefits-policy-system, benefit-and-tax-rules, free-tax-prep-roundtable |

## 9. People, terms & names
- **People:** Graham (owner, Graham O'Neill).
- **Terms:** second factor = TOTP, backup code or passkey with user verification; "cutover" = moving production database; "role gate" = test that the login user is superuser or bypassrls; Auth Proxy = Cloud SQL Auth Proxy.
- **Names in use:** `migrate-deploy.mjs`, `database-url.js` (`artifacts/api-server/src/database-url.js`), `staff-second-factor.js`, `staff_session_assurance`, `agency_tenant_runtime`, migration `0026_staff_second_factor`, `RECORDING_DATABASE_URL`, `docs/database-cutover-google-cloud-sql.md`. Retired name `cpvp` is not used.

## 10. Work state
| Item | Status | Version / location | Notes |
|---|---|---|---|
| Staff second factor (server and web) | Merged, deployed | PRs #52, #54 | Live bundle contains "Set up a passkey" and "Sign-in security" |
| Migration 0026 on Neon main | Applied | Neon br-calm-sky-bb2k8ce0 | Production now uses Railway Postgres, not Neon |
| Cutover plan | Merged | PR #65, `docs/database-cutover-google-cloud-sql.md` | Steps 2 to 5 for fresh-start path |
| Cloud SQL instance | Not created | Graham doing it in console | Blocking |
| Railway Auth Proxy service | Not started | | Needs instance connection name and key secret |
| Neon recording-staging | Unmigrated (0018) | br-winter-surf-bbctbuwg | Staging DB status unknown |
| PR #59 (Aikido raw-body upgrade) | Open, not mine | | No action taken |

## 11. Next steps
1. **Next action:** Wait for Graham to send the instance connection name (`project:region:instance`) and confirm the service account key is saved as a secret on a Railway proxy service.
2. With his approval before each change: create the Auth Proxy service and private address; run the role gate test on the empty database; set `DATABASE_URL` to the proxy address and remove `RAILWAY_DATABASE_URL` and `NEON_DATABASE_URL`; deploy (pre-deploy runs `migrate-deploy.mjs`); verify `/api/healthz`, `/v1/health`, and the owner setup screen.
3. Owner creates the first owner with `OWNER_SETUP_CODE`, enrolls a passkey or authenticator, saves backup codes.
4. Optional follow-ups: mobile staff sign-in second factor screen; audit-log backup-code regeneration and passkey add.

## 12. Open questions ⚠️
- Is there a separate staging database or service? None found in Railway. Neon `recording-staging` is only at 0018.
- Graham's answer on whether to also decommission the old Railway Postgres and Neon after cutover is not given (do not delete without approval).

## 13. Re-attach checklist
- [ ] `docs/database-cutover-google-cloud-sql.md`: in the repo, read it first.
- [ ] `AGENTS.md` and `.agents/memory/MEMORY.md`: in the repo, project rules.

---
<sub>Audit: 13/13 sections · 12 rules · 3 corrections · 20 data points · secrets removed: none found · generated by active-memory</sub>
