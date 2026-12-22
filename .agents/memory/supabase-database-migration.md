---
name: Supabase database migration
description: Owner-selected replacement for Neon and the safe cutover boundary.
---

Supabase is the owner's chosen replacement for Neon. Do not upgrade Neon or point the live application at an empty Supabase database. Keep Neon intact until the full data migration is verified.

**Why:** The owner chose a new database provider instead of upgrading Neon.

**How to apply:** Use PostgreSQL-compatible connections and verify schema and existing data on the target before changing the production connection.
