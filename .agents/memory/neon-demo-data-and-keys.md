---
name: Neon demo dataset and key hygiene
description: Confirmed PII posture of the linked Neon dataset and constraint against revoking active partner keys without owner authorization
---

- The linked Neon database contains sample demo records with no PII and is safe for demo use (confirmed by the user on December 8, 2026). Revalidate this assumption before storing any real claimant or staff PII.
- Seven active partner public keys in the linked Neon database match historical sample signing keys that existed in earlier Git history. Never revoke, rotate, or mutate those database records without explicit user authorization.
- **Why:** Read-only posture on the live database prevents accidental data loss or unexpected breakage until the owner explicitly approves key rotation or cleanup.
- **How to apply:** Treat Neon as read-only unless the user explicitly authorizes writes, key revocations, or seeding. Disclose the historical key exposure whenever discussing production readiness.
