---
name: Railway database migration
description: Owner-selected replacement for Neon and the safe cutover boundary.
---

Railway Postgres is the owner's chosen replacement for Neon. The owner permits rebuilding the app database without copying old Neon records because that data is not important. Keep Neon intact; it does not need to be upgraded or used as the source for the rebuild.

The owner wants the database to remain within the selected provider's storage limit.

**Why:** The owner selected Railway Postgres and authorized rebuilding rather than preserving old database records.

**How to apply:** Apply and verify schema migrations, inspect seeds, and confirm secure first-owner setup before changing production. Recreate only records available through approved product setup; do not invent demo data. Check the active provider's storage limit rather than assuming a fixed cap.
