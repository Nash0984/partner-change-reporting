---
name: Product surface decisions
description: Owner decisions to remove the Canvas sandbox and the browser-based partner demo tester
---

- Project name: `community-partner-verification-reporting-portal` (confirmed by the user on December 8, 2026). Use this name in reports, headings, and documentation.
- Keep only the standalone web app (`artifacts/partner-change-reporting`) and API server (`artifacts/api-server`); do not recreate a Canvas mockup sandbox.
- Do not expose public demo partner signing credentials (`/v1/demo/credentials`) or a browser-side partner signing tester; partners integrate via the signed API documented at `/openapi.json`.
- **Why:** The owner explicitly removed the Canvas sandbox to avoid confusion with the real application, and rejected exposing demo signing credentials in the UI.
- **How to apply:** Edit the standalone web artifact directly for UI changes, and keep sample signing keys restricted to ephemeral in-memory test runs.
