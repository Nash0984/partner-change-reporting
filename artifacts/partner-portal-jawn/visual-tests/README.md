# Visual layout checks

The Playwright suite captures the public home, application-unavailable state,
resident case access, community partner page, sign-in and guide, staff sign-in, first-owner setup,
agency report queue, and platform health dashboard. It runs each page at desktop
(1440 × 1000), tablet (768 × 1024), and phone (390 × 844) viewports. The
OpenAPI fixture comes from the API artifact's live specification builder; other
API responses are fixed test fixtures. No database, account, or form submission
is involved.

Run the checks from the repository root:

```sh
pnpm --filter @workspace/partner-portal-jawn run test:visual
```

When a layout change is intentional, refresh the expected screenshots:

```sh
pnpm --filter @workspace/partner-portal-jawn run test:visual:update
```

Review every changed image under `visual-tests/__screenshots__/` before
accepting the refresh. Then rerun `test:visual` without the update command to
confirm the committed screenshots pass as the baseline. Playwright uses its
managed Chromium by default. To use an already-installed browser, set
`PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to its executable path.
