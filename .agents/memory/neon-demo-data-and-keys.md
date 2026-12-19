---
name: Neon demo dataset and key hygiene
description: Confirmed PII posture of the linked Neon dataset, and the owner's decision on December 12, 2026 to skip rotating the seven sample partner keys
---

- The linked Neon database contains sample demo records with no PII and is safe for demo use (confirmed by the user on December 8, 2026). Revalidate this assumption before storing any real claimant or staff PII.
- Seven active partner public keys were reported to match historical sample signing keys from earlier Git history, and an earlier note placed them in the linked Neon database. On December 12, 2026 the owner decided to skip rotating them: every case is sample data and there are no customers. The same day a check of `neondb` and `partner_reporting_fresh` in the Neon project now named `partner-portal-jawn` (formerly `community-partner-verification-reporting-portal`) found no partner keys, so where the seven keys live is unverified. Rotate before the first real partner is added.
- **Why:** The owner judged a forged sample report harmless. Read-only posture on the live database still prevents accidental data loss.
- **How to apply:** Do not rotate or revoke these keys unless the owner asks. Treat Neon as read-only unless the user explicitly authorizes writes, key revocations, or seeding. Disclose the historical key exposure whenever discussing production readiness, and raise rotation before any real partner is added.
