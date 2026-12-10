---
name: Product surface and jurisdiction decisions
description: Owner decisions about product surface, jurisdiction identity, and role-specific access
---

- Project name: `community-partner-verification-reporting-portal` (confirmed by the user on December 8, 2026). Use this name in reports, headings, and documentation.
- Keep only the standalone web app (`artifacts/partner-change-reporting`) and API server (`artifacts/api-server`); do not recreate a Canvas mockup sandbox.
- Do not expose public demo partner signing credentials (`/v1/demo/credentials`) or a browser-side partner signing tester; partners integrate via the signed API documented at `/openapi.json`.
- **Why:** The owner explicitly removed the Canvas sandbox to avoid confusion with the real application, and rejected exposing demo signing credentials in the UI.
- **How to apply:** Edit the standalone web artifact directly for UI changes, and keep sample signing keys restricted to ephemeral in-memory test runs.
- Jurisdiction codes identify geographic or government units, not only states; an agency belongs to the unit identified by its jurisdiction code. Every role must have distinct access scopes.
- **Why:** The owner clarified that agencies and partners may operate across non-state and multiple jurisdictions.
- **How to apply:** Model jurisdiction codes separately from states, associate agencies with their jurisdiction, and define distinct access scopes for every role.
- The owner does not know where the current staff roles and program-access rules originated.
- **Why:** The owner said they do not know where those rules came from.
- **How to apply:** Treat the existing rules as observed implementation, not evidence of owner intent; trace their provenance before using them as the target access model.
- All 41 IEE program codes are in scope, and their complete workflows, including tax, must be implemented inside the current app rather than provided as links to another app.
- **Why:** The owner selected all 41 codes, requested full tax and benefit workflows, and corrected the app boundary explicitly.
- **How to apply:** Use the IEE list as the target inventory, verify each code's actual rules and workflows, and implement the workflows in Partner Change Reporting.
- Partner API response changes stay on the existing API paths; do not introduce a separate `/v2` path just for breaking response changes. Document additions as optional, and record and notify partners about breaking response changes before they take effect.
- **Why:** The owner described the `/v1` and `/v2` split as artificial and chose one path with change notices.
- **How to apply:** Keep route paths stable and record response contract changes in the OpenAPI history; send partner notice before breaking behavior takes effect.
