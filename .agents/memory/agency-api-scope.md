---
name: Agency API scope
description: Owner decision for selecting agency scope and serving the mobile preview before agencies are configured.
---

Select an agency only from the trusted server-side `AGENCY_KEY` configuration; never choose agency scope from the request hostname. When no agency key is configured, the public design-theme endpoint returns the shared default theme, public reference data remains available, and agency-data routes fail closed. The owner confirmed there are no verified agency domains yet (December 15, 2026). This preview behavior does not change the requirement for an agency-approved origin before external partners send test requests.

**Why:** The owner approved removing hostname-based agency discovery because no verified agencies exist, while keeping agencies apart.

**How to apply:** Keep one explicit agency scope per API deployment. Do not invent an agency, request an approved domain solely to load the mobile preview, or run agency data queries without a configured scope.
