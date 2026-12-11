---
name: API routing versioning
description: Project guidance for shared authentication routing across API endpoints.
---

Do not maintain separate authentication routing behavior for `/v1` and `/v2` merely because the prefixes differ. Use a version-independent path scope that covers the product's protected API routes.

**Why:** The owner said a V1/V2 distinction here is arbitrary and confusing.

**How to apply:** When changing shared cookies or middleware, scope it to the common application/API path instead of a version-specific prefix, unless the owner makes a new explicit versioning decision.
