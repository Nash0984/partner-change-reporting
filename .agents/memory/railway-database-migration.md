---
name: Railway database migration
description: Owner-selected replacement for Neon and the safe cutover boundary.
---

Railway Postgres is the owner's chosen replacement for Neon. Do not upgrade Neon or point the live application at an empty Railway database. Keep Neon intact until the full data migration is verified.

The owner wants the database to remain within the selected provider's storage limit.

**Why:** The owner selected the existing Railway Postgres service as the target.

**How to apply:** Use PostgreSQL-compatible connections and verify schema, seed data, and existing records on the target before changing the production connection. Check the active provider's storage limit rather than assuming a fixed cap.
