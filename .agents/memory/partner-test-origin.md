---
name: Partner test origin
description: Product decision for identifying a safe test endpoint for partner report integrations
---

Do not invent or publish a partner sandbox URL or demo credentials. Before a partner sends test requests, require the agency to provide the approved HTTPS staging origin and test records directly. Internal recording staging does not establish partner approval.

**Why:** On December 14, 2026, no approved partner test endpoint was documented. The owner chose to require agency-supplied staging details rather than guess or expose credentials.

**How to apply:** Keep partner setup instructions environment-neutral until the agency supplies an expressly approved staging origin and test records. Never direct partner examples to production, local data, or internal recording fixtures.
