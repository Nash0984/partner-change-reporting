---
name: Hosting
description: Where the portal and its database run, and what the owner has decided about both.
---

Since December 26, 2026 production runs on Railway: https://verify.appliedpolicysystems.com points there, with Railway's own Postgres. A copy on Render's free plan, with an empty Neon free database, is suspended (checked January 1, 2027) and can be resumed as the way back.

Earlier choices this replaces: Neon as the production database (until December 22, 2026), a Google Cloud SQL plan that was cancelled on December 25 before anything was built, and Render with Neon as production (December 25 to 26).

On January 1, 2027 the owner chose Google Cloud as the next host, in a new separate project. This replaces the instruction not to restart the Google Cloud plan. Production stays on Railway until the move is done. Cloud SQL cannot give the app a login that bypasses row-level security, so migration 0029 gives it a platform role instead: see `deploy/google-cloud/README.md`.

**How to apply:** Keep `render.yaml`, and do not delete either copy, until the owner says so. Do not suggest paid plans on Railway or Render. Railway migrates the database in its pre-deploy step. Render's free plan has no such step, so the server migrates itself at startup there. The visitor's address comes from a different header on each host (`resolveClientIp` in `app.ts`). Neon allows 100 compute hours a month, and in December a maintenance job every five minutes used up an earlier allowance, so do not add anything that queries the database on a short timer. Daily backups come before the first real partner signs up.
