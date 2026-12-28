# Visual layout checks

The Playwright suite captures full-page screenshots of the public home, the
application-unavailable state, staff sign-in, and first-owner setup. It runs
each page at a 1440 × 1000 desktop viewport and a 390 × 844 phone viewport.
The API responses are fixed test fixtures; no database, account, or form
submission is involved.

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
managed Chromium by default; install it on a new machine with
`pnpm --filter @workspace/partner-portal-jawn exec playwright install chromium`.
