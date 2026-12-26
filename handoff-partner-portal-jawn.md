# active-memory handoff: partner-portal-jawn (takeover, deploy, rename)

> Point-in-time handoff from one chat on 2026-12-19. It is background notes, not project policy; project rules live in `.agents/memory`. Resource IDs and account emails are withheld on purpose: find resources by name with the Railway, Neon and Cloudflare tools.

> **Hosting update, December 26, 2026.** Production runs on Railway with its own Railway Postgres. A copy on Render's free plan, with an empty Neon database, stays up as the way back. Where this file says where the portal or its database runs, go by the Deploy section of `README.md` instead. Lines corrected below carry their own date.

**Handoff #1** · 2026-12-19 · Lineage: #1 (2026-12-19): took the repo over from Replit, cleared Sonar findings, fixed Railway builds, migrated both databases, set auth secrets, moved production to verify.appliedpolicysystems.com, renamed packages and services, wrote the README.

## 0. Instructions for Claude (read first)

You are continuing work from a previous chat. That chat is gone; this file is the complete context and the source of truth.

1. Read this whole file before replying.
2. Follow sections 3 (Style), 4 (Hard rules) and 5 (Corrections) in every reply, for the rest of this chat. They override your defaults.
3. Use the values in section 8 exactly. Never round, re-estimate, or "correct" them.
4. Do not suggest anything listed in section 7 (Changed / rejected) again unless the user brings it up.
5. Code word: None active. If the user types /amcodeword, start every reply with the phrase they choose (default "Yes Boss!").
6. Your first reply: at most 5 lines covering the goal, the current state, and the next step (section 11). Mention any files from section 13 that were not attached. Ask the questions in section 12 if there are any. End with "Ready to continue with <next step>?" Then wait for the user's go.

## 1. Mission
- **Goal:** Run and maintain `partner-portal-jawn` (the repo `Nash0984/partner-change-reporting`, local clone `/home/user/partner-change-reporting`), taken over from Replit by Claude Code. It is a benefits verification and reporting portal: community partners send signed work-activity and exemption reports, caseworkers review them for SNAP and Medicaid, residents control consent. It also has 41-program eligibility screening and VITA tax prep.
- **Done looks like:** Production and staging deploy from `main`, the owner account exists, the repo and all records carry the new name, SonarCloud gate on `main` passes, no old-name leftovers.
- **Why it matters / context:** Pre-customer product. Every case is sample data. Only the owner knows the site.

## 2. About the user (as relevant to this work)
- **Graham O'Neill**, owner, Applied Policy Systems. Runs a family of "JAWN" products: `jawn_iee`, `jawn_the_younger`, `JAWNmono1`, `qc_platform`, `benefit-and-tax-rules`, `tax-benefits-policy-system`, `jawn_vita_efile_diy`.
- Directs with short commands, wants Claude to do infrastructure work itself, merges PRs himself.
- Speech-to-text artifacts appear in his messages ("Steve VP" means cpvp, "Stephanie" is not a real person).
- Tools connected for Claude: GitHub (this repo only, no settings writes), Railway, Neon, Cloudflare, Render (limited), SonarCloud (read-only, see section 12), Codacy, Gitar and SonarCloud PR bots.

## 3. Style & communication
- **Output style (system rules):** answer in the first sentence. One idea per sentence, 8 to 20 words, active voice. Every claim carries a number or a name. No em dashes or en dashes. No "X, not Y" contrasts: state what each does. Banned words: significant, robust, comprehensive, leverage, scoped, precisely, buildable.
- **Subject:** topic as subject. No "I", "me", "my", "let me", "I'll". Report results, not actions.
- **Length:** chat replies 150 words max; findings lists under 300 words; documents and walkthroughs may run longer. Lists for parallel items, prose for arguments. Headers only in text over 500 words.
- **Endings:** last sentence is a fact or one question. No closing offers or recaps.
- **User preference:** "Ask clarifying questions before giving detailed answers."
- **Avoid:** re-checking things already merged or finished, probing unrelated projects, long summaries.

## 4. Hard rules (word for word)
1. "Ask clarifying questions before giving detailed answers."
2. "It's merged. Why do you keep checking?" (stop re-checking merged PRs; check only for a stated purpose)
3. "You have permission use skills that are relevant and plug-ins that are relevant"
4. "Each session has to call my attention to it if they want me to answer it and they also need to make sure they are not truncating themselves at all" (ask plainly when an answer is needed; write a handoff before context gets long)
5. "You can do all of those so do them" (do what tools allow; report plainly what is blocked)
6. "You have access to neon in full" (use Neon to find things yourself; do not ask Graham for database hosts)
7. "Rename everything and all the records, including GitHub, give a better description of what the actual repository does in functionality today based on the code."
8. "We shouldn't call Steve VP anymore. Whatever that is cuz it's the old name" (cpvp is retired)
9. Repo memory (`.agents/memory`, owner decisions): keep partner-reporting rules in plain code and database checks, never live Z3; Neon is read-only unless the owner authorizes writes; never invent a partner sandbox URL or demo credentials; select agency scope from the server `AGENCY_KEY`, never from the request hostname; Telnyx for SMS and email, Lob for mail; staff enter facts through labeled fields, never raw JSON; no FTI handled now; rotate the 7 sample partner keys before the first real partner.
10. PR workflow: develop on branch `claude/practical-archimedes-rzz8dy` (restart it from `origin/main` after each merge), open draft PRs, subscribe to PR activity, end commit messages and PR bodies with the attribution lines the session gives. Never merge or approve; Graham merges.

## 5. Corrections log
| # | Claude did | The user wanted |
|---|---|---|
| 1 | Kept querying after PRs merged | "It's merged. Why do you keep checking?" Stop unless a stated purpose needs it |
| 2 | Probed other Neon projects to find production's database (user denied one query) | Later: "You have access to neon in full". Find it with Neon, no questions about it |
| 3 | Asked Graham for the production database details | He does not have them. Claude finds them |
| 4 | Said the production address stays `cpvp...` | Retired as the old name; production now `verify...` |
| 5 | Recommended keeping folder and package names | Later "Rename everything": folder and package renamed in PR #41 |
| 6 | Used long summaries | Terse style per section 3 |

## 6. Decisions
| Decision | Why |
|---|---|
| Take over development from Replit; Replit files stay | User chose "Take over development only" |
| Repo name target `partner-portal-jawn`; product name "Partner Portal JAWN" | User's instruction via another chat; user confirmed in this chat |
| Production hostname `verify.appliedpolicysystems.com`; remove `cpvp` | Names the unique function (partner verification); user chose "verify" and "Remove it" |
| Keep `tabIndex={0}` on 21 scrollable tables (Sonar S6845) | Keyboard users need it to scroll |
| Reject Gitar's absolute-URL fix; use `//` pathname rejection in `sameOriginPath` | Smaller, keeps fetch tests valid |
| Keep audit-log signing prefix `partner-change-reporting/audit-log/` | Signed checkpoints already carry it; changing it breaks verification |
| `BETTER_AUTH_SECRET` set from Railway `${{ secret(64) }}` | Value never appears in chat |
| Migrations run before each deploy (Railway pre-deploy command); on Render the server runs them at startup (December 25, 2026) | `dist/migrate-deploy.mjs` runs `migrateSchema` on the deployment database; `db:migrate` stays development only |
| Restart production once after migration | Better Auth instance and its failed schema check are cached per process |
| CORS wildcard (`origin: '*'`, S5122 in `app.ts`) left for the owner | Looks intentional for mobile web preview and signed partner API |

## 7. Changed / rejected
- GitHub repo `partner-change-reporting` → `partner-portal-jawn` (NOT yet done: GitHub refused, HTTP 403 from the proxy).
- Product id `community-partner-verification-reporting-portal` → `partner-portal-jawn`.
- Production address `cpvp.appliedpolicysystems.com` → `verify.appliedpolicysystems.com` (done).
- Package `@workspace/partner-change-reporting` and folder `artifacts/partner-change-reporting` → `@workspace/partner-portal-jawn`, `artifacts/partner-portal-jawn` (done, PR #41).
- Railway services: `community-partner-verification-reporting-portal` → `partner-portal-jawn` (production); `partner-reporting-api-staging` → `partner-portal-jawn-staging` (done).
- Neon project `community-partner-verification-reporting-portal` → `partner-portal-jawn` (done).
- Removing the `tabindex` attributes ❌ (breaks keyboard scrolling).
- Marking Sonar `S4790` and both `S5332` as Safe or False Positive: wanted, blocked by 401.
- Offering Graham a choice of Neon DB hosts ❌ (he does not have them).

## 8. Data & facts (exact)
**Repo and PRs:** `Nash0984/partner-change-reporting`, default branch `main`. Merged PRs: #37 (14 `S8786` regex fixes), #38 (`S8476` request-origin guard), #39 (stale lockfile entry), #40 (document `BETTER_AUTH_SECRET`), #41 (rename plus README), #42 (OpenAPI title and meta description), #43 (record move to verify). Node 26 required (local sandbox runs 22 with `--config.engine-strict=false`). Tests: API `231` (230 pass, 1 skipped), web `23`, walkthrough videos `13`.

**Railway**
| | Production | Staging |
|---|---|---|
| Project (still old name) | `community-partner-portal` | `community-partner-portal-staging` |
| Environment | `production` | `staging` |
| Service | `partner-portal-jawn` | `partner-portal-jawn-staging` |
| Address | `https://verify.appliedpolicysystems.com` (port 8080) | `https://partner-reporting-api-staging-staging.up.railway.app` |
| Variables (names) | `AUDIT_CHECKPOINT_SIGNING_KEY`, `RAILWAY_DATABASE_URL` (used first since December 22, 2026), `NEON_DATABASE_URL`, `NODE_ENV`, `OWNER_SETUP_CODE` (not used now that the owner exists), `PUBLIC_ORIGIN`, `BETTER_AUTH_SECRET` | `AGENCY_KEY`, `BASE_URL`, `BETTER_AUTH_SECRET`, `PUBLIC_ORIGIN`, `RECORDING_DATABASE_URL`, `RECORDING_ENVIRONMENT` |
Both services report builder RAILPACK, healthcheck path `/v1/health`; `railway.json` names the Dockerfile and `/api/healthz`. Last verified: both deploy `main` successfully; `/api/healthz`, `/v1/health`, `/api/auth/ok` return 200; `ownerExists` was `false` on both. Update, December 25, 2026: production returns `true` (owner created after PR #66, passkey added); staging was not rechecked.

**Neon** project `partner-portal-jawn`. Production database until December 22, 2026: `neondb` on branch `main`. After that, production used Railway Postgres. Staging database: `partner_reporting_fresh` on branch `recording-staging`. Backup branch before the production migrations: `backup-before-migrations-0018-0024-2026-12-18`. Both databases at migration `0024_rls_platform_auth_hooks`, 25 applied. Production dropped 4 obsolete `owner_setup_codes` rows; staging dropped 2. Other Neon projects belong to other products.

**Cloudflare** zone `appliedpolicysystems.com`, name servers `leah.ns.cloudflare.com` and `patrick.ns.cloudflare.com`. Records added: CNAME `verify` to `4afa443k.up.railway.app` (DNS only, TTL 120) and a Railway verification TXT `_railway-verify.verify`. Deleted: the `cpvp` CNAME and its verification TXT. Sibling records `navigator` and `qc` belong to other products; do not touch them.

**SonarCloud** org `nash0984`, project `Nash0984_partner-change-reporting` (PR analyses also run on `sonarqube.us`). Gate on `main` last read: ERROR, only `new_security_rating` = 4 (needs 1). Open before the rescan: 31 issues (21 `S6845` tabindex, 3 `S7773`, rest vulnerabilities). Vulnerabilities: `S4790` `staff-accounts.js:134` (SHA-1 for the Have I Been Pwned range prefix, false positive), `S5332` `mef-xml.js:7` and `:8` (XML namespace URLs, false positives), `S8476` (fixed in #38), `S5122` CORS `app.ts:85` (owner's call). Issue keys to mark: (issue key withheld) (S4790), (issue key withheld) and (issue key withheld) (S5332), transition `falsepositive` plus a comment.

**Sibling repo change (other sessions, 2026-12-19):** the source repo `jawn_the_younger` (this code was ported from it; 5 files here mention it) was to be renamed `agency-benefits-and-tax-platform-jawn`. PR #44 here renamed references to it; PR #45 reverted that because the owner decided the GitHub repo keeps the name `jawn_the_younger` for now. This does not change this repo's target name `partner-portal-jawn`. `main` is at `6f6d6a5` (merge of #45).

**Other:** Render service `partner-change-reporting`, suspended by the user Dec 12, auto-deploy on commit. Gitar bot approves PRs; auto-merge is off in repo settings (`allow_auto_merge: false`). Audit-log prefix in `audit-log.js`: `partner-change-reporting/audit-log/`.

## 9. People, terms & names
- **People:** Graham O'Neill (owner, merges PRs, his Railway account email is on his Railway account).
- **Terms:** JAWN = Graham's family of benefits tools. IEE = `jawn_iee`, the 41-program eligibility engine this repo's catalog is aligned with. cpvp = old product name (community partner verification portal), retired. FTI = federal tax information (not handled).
- **Names in use:** `partner-portal-jawn`, `@workspace/partner-portal-jawn`, `artifacts/api-server`, `artifacts/partner-portal-jawn`, `artifacts/mobile`, `BETTER_AUTH_SECRET`, `PUBLIC_ORIGIN`, `AGENCY_KEY`, `sameOriginPath`, `migrateSchema`.

## 10. Work state
| Item | Status | Version / location | Notes |
|---|---|---|---|
| Code rename, README, lockfile, auth docs | Final, merged | `main` after PR #43 | README written from code |
| Railway deploys (prod and staging) | Working | deploy of `main` | Rebuild only on merge |
| Production auth and database | Working, owner created | `verify...` | Created December 25, 2026, with a passkey |
| Staging auth and database | Working, no owner | staging address | Staging owner optional |
| Sonar false positives | Not marked | keys in section 8 | Blocked by 401 |
| `sonarcloud.io` network secret | Still present, harmful | environment network secrets | Replaced the working read-only credential; reads and writes return 401 |
| GitHub repo rename | Not done | needs Graham | HTTP 403. Repo is still `Nash0984/partner-change-reporting` |
| GitHub repo description | Set by someone else (not Claude) | repo settings | Text: "A web, mobile, and API platform for public-benefit application intake and agency case operations, with resident status and consent tools, community-partner reporting, staff eligibility and renewal review, notices, VITA return preparation, and agency administration." |
| Railway project renames | Not done | needs Graham | No tool can rename a project |
| Render leftover service | Not done | needs Graham | No rename or delete tool |
| Replit Repl rename | Not done | needs Graham | No tool |
| Outside sites using `public/videos/partner-change-reporting/` | Unknown | grahamoneill.com, Applied Policy Systems site | Docs now say `public/videos/partner-portal-jawn/`; not visible from here |
Local clone: `handoff-partner-portal-jawn.md` (this file, committed on a branch by a stop hook's request; delete it from the repo when the next session no longer needs it).

Gotchas: on Railway, migrations run in the pre-deploy step; on Render's free plan they run at app startup (December 25, 2026); `ensureSchema` is for tests. Restart the Railway service after migrating a database (auth instance cached). Neon writes were done with `run_sql_transaction` using SQL generated by a dry run of `migrateSchema` in `artifacts/api-server/src/partner-reporting/schema-migrations.js`. pnpm install needs `--config.engine-strict=false` on Node 22. After the GitHub rename, this session's GitHub scope (old repo name) may stop accepting pushes.

## 11. Next steps
1. **Next action:** ask Graham plainly whether he deleted the `sonarcloud.io` network secret.
2. After the secret is gone: mark the 3 Sonar false positives, recheck the `main` gate, and rename the Sonar project key and name if still wanted.
3. Ask Graham to decide the CORS finding `S5122`.
4. After Graham renames the GitHub repo: update the git remote and `gh` calls to `Nash0984/partner-portal-jawn`, check Railway source and deploy trigger, check Sonar and Gitar still comment on PRs.
5. Graham still does: Railway project renames, delete the suspended Render service, rename the Replit Repl, update outside sites.

## 12. Open questions ⚠️
- Does Graham want the CORS wildcard replaced with an allowlist (risk: breaks mobile web preview)?
- Does Graham want the staging owner account created too?
- Which outside sites use `public/videos/partner-change-reporting/`?
- Does the paused `jawn_the_younger` rename (PR #44 reverted by #45) affect when this repo should be renamed to `partner-portal-jawn`? Graham confirmed `partner-portal-jawn` in this chat; ask him only if he mentions both.

## 13. Re-attach checklist
Nothing to attach. The repo clone is at `/home/user/partner-change-reporting`; read `.agents/memory/MEMORY.md` there first.

---
<sub>Audit: 13/13 sections · 10 rules · 6 corrections · 40 data points · secrets removed: none found · generated by active-memory</sub>
