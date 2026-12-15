---
name: Pre-customer status
description: Whether the product has live client cases or customer data
---

On 2026-12-09, the user said the product has no actual cases or clients because there are no customers to sell to yet. Existing case entries are demonstrations, not live records.

On 2026-12-14, the user clarified that the current hosted application is not used by anyone else and is known only to the user, even though its Railway environment is labeled `production`.

**Why:** the user stated the product's current business stage.

**How to apply:** Distinguish provider environment labels from actual external use. Do not expect a live eligibility-system feed or production client records during development. Use demo and test records only until the user says the product has customers.
