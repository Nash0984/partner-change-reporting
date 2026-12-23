---
name: Supabase database migration
description: Owner-selected replacement for Neon and the safe cutover boundary.
---

Supabase is the owner's chosen replacement for Neon. Do not upgrade Neon or point the live application at an empty Supabase database. Keep Neon intact until the full data migration is verified.

The owner chose Supabase Free for demo use. Account for its inactivity pause and lack of automatic database backups; do not silently upgrade the plan.

**Why:** The owner chose a new database provider instead of upgrading Neon.

**How to apply:** Use PostgreSQL-compatible connections and verify schema and existing data on the target before changing the production connection. For Supabase, keep the Free plan unless the owner changes that choice.
