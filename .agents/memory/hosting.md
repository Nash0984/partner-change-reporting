---
name: Hosting
description: Where the portal and its database run, and what the owner has decided about both.
---

On December 25, 2026 the owner asked for free hosting ("I need something that's free") and then to move at once ("Move it here now. Don't wait till January 1st"). Production moves from Railway to a Render free web service in Virginia with a new, empty Neon free database on Postgres 18. Railway and its Postgres keep serving https://verify.appliedpolicysystems.com until that address points at Render.

Earlier choices this replaces: Neon as the production database (until December 22, 2026), Railway Postgres (from December 22), and a Google Cloud SQL plan that was cancelled on December 25 before anything was built.

**Why:** Hosting must cost nothing while the product has no customers. Old records are samples, so nothing is copied to the new database and the owner account is created again.

**How to apply:** Do not suggest paid plans or restart the Google Cloud plan. Render's free plan has no pre-deploy step, so the server migrates itself at startup there. Neon allows 100 compute hours a month, about 400 hours awake at the smallest size. In December a maintenance job every five minutes kept the old Neon database awake and used up its allowance, so do not add anything that queries the database on a short timer. Daily backups come before the first real partner signs up. Ask the owner before shutting Railway down.
