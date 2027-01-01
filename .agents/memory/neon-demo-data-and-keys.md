---
name: Sample partner keys
description: The owner's decision on December 12, 2026 to skip rotating the seven sample partner keys until the first real partner
---

Seven partner public keys matched sample signing keys from earlier Git history. On December 12, 2026 the owner decided to skip rotating them, because every case is sample data and there are no customers. A check of the Neon databases that day found no partner keys, and production has run on a new, empty Railway database since December 26, 2026.

**Why:** The owner judged a forged sample report harmless.

**How to apply:** Do not rotate or revoke keys unless the owner asks. Mention the exposure whenever discussing production readiness, and raise rotation before any real partner is added. Treat hosted databases as read-only unless the owner authorizes writes.
