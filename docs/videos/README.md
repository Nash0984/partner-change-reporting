# Walkthrough videos

Three silent videos cover the person, caseworkers, and administrators. Record only against a dedicated staging environment with separate `WALKTHROUGH-*` cases and a pending report already submitted for the dedicated SNAP walkthrough case. Partner reports are submitted through the signed API, not through this website.

| File | Title | Role | Starts at | Ends when |
| --- | --- | --- | --- | --- |
| `person` | Choose who can send your information | The person | The consent page sign-in, with a staff-issued code | The person signs out after stopping and re-granting one organization |
| `caseworker` | Review a report and give a code | Caseworker | Staff sign in, with a pending report for the dedicated SNAP walkthrough case in `report-id.txt` | The caseworker gives a code and signs out |
| `admin` | Run the service | Admin | Signed in as administrator (caseworker clip shows staff sign-in) | Adds a partner and staff account, reads the audit log check, and signs out |

Run the linked videos in this order: `caseworker`, then `person`. Before running `caseworker`, submit a pending report for the dedicated SNAP walkthrough case through the signed partner API in staging and save its report ID in `report-id.txt` inside `OUT_DIR`. The caseworker run approves that report and saves the one-time code it issues (`person-code.txt`). The person run signs in with that code, so run it directly after the caseworker video. The `admin` video is a separate scenario and does not use the caseworker-issued person code.

## Before recording

1. Use a staging service backed by a staging database that contains only recording fixtures. Never point the recorder at a live service. The recorder has no default URL and refuses to run unless `RECORDING_ENVIRONMENT=staging`.
2. Configure the staging API with `RECORDING_ENVIRONMENT=staging` and a dedicated `RECORDING_DATABASE_URL`. The API and the setup/cleanup commands must use the same staging connection. In this mode the API refuses to fall back to `NEON_DATABASE_URL` or `DATABASE_URL`, and refuses a recording URL that resolves to the same host and database as either value. Keep this setting out of production. Run setup and cleanup in the staging API service environment; do not substitute the development workspace database.
   The dedicated Neon recording project is on the Free plan. Neon fixes its idle-suspension interval at five minutes; `suspend_timeout_seconds: 0` means the plan default, not “never suspend,” and Free does not support custom intervals. The API disables periodic database maintenance, reporting, and metrics jobs in recording staging so the service does not continually wake this compute. Normal API requests and the setup/cleanup commands still connect on demand; Neon resumes the compute for those connections. The API closes idle pooled connections after 30 seconds, after which Neon can suspend the compute following its idle window.
3. Set `BASE_URL` to the running staging web app. Setup and cleanup check that the API at this origin reports its staging environment. Both the API and the commands resolve the same `RECORDING_DATABASE_URL`; run them in the same staging service environment. Recording still uses the real running app, not a local mock or fixture-only UI.
4. Run fixture setup from the staging API service environment:

   ```
   pnpm --filter @workspace/api-server recording:setup
   ```

   Each staging agency keeps its rows apart by `agency_key`. Run setup with that agency selected, for example `PGOPTIONS="-c app.agency_key=<agency key>"`, so the cases, consents and staff accounts it writes belong to the agency the recorder's site serves. Without it the rows have no agency and the site cannot see them.

   Setup creates or updates the three configured `WALKTHROUGH-*` cases, grants consent to the named staging partner on the SNAP case, and provisions the two dedicated staff accounts. It requires the partner to be approved, to have a partner type and to have an active data-sharing agreement. It returns an error before writing if the staging service, database schema, partner, or account inputs are not ready.
5. Use the staging partner configured for walkthrough submissions. Do not copy a live partner key or create a browser-visible private key. Submit the walkthrough report through the signed API after setup and save its ID as `report-id.txt` inside `OUT_DIR`.
6. Use separate non-owner staff accounts for the caseworker and administrator walkthroughs. Reserve the `walkthrough.` username prefix and all three configured case IDs for these fixtures. Generate passwords with a password manager and store them in the staging service's Secrets; setup checks the password rules and never prints the passwords.
7. Confirm the staging service is running the version you intend to record. The recorder runs a fail-closed guard that stops immediately and loudly (`RECORDING GUARD BLOCKED [...]`, exit code 1) before any write can reach the server if:
   - `RECORDING_ENVIRONMENT` is not `staging`, `BASE_URL` is missing or insecure, or any case ID lacks the `WALKTHROUGH-` prefix;
   - a report submission, consent change, access-code issue, or staff approval targets a case outside the three configured walkthrough cases;
   - a partner key revocation or staff account status change targets a partner or staff user not created during that recording run;
   - a write request targets another site, sends invalid JSON, or hits an unapproved write route;
   - `caseworker` runs without `report-id.txt`, or `person` runs without `person-code.txt`.
8. Run the offline preflight before recording:

   ```
   node docs/videos/preflight.mjs
   ```

   It checks every video target and named page label against the app's authored source: `index.html`, `consent.html` and the React files under `src/`, including `data-testid` values set through a component's `testId` prop. It does not open a browser, sign in, call the API, or change data. The recorder runs the same check before opening Chromium and stops if any target is stale.
9. If the check fails, update the affected selector or spoken label in `beats.mjs` to match the current page source, then rerun the check. If a target page or action no longer exists, remove or rewrite that beat to describe a supported page; do not change the product page merely to satisfy an old caption. Do not record until the check passes.
10. Tools: Playwright with Chromium (`PW_PATH` points at its folder), ffmpeg built with libass, and the Inter font installed.

## Measure the recording database cold start

This opt-in check waits for the dedicated Neon compute to report `idle`, makes one read-only request to the staging API health route, reports that request's duration, and waits for the compute to return to `idle`. It does not run fixture setup or write database records. It can take several minutes on each side of the health request, so it is not part of the regular test suite.

Run it from the staging API service environment, where `BASE_URL` and `RECORDING_DATABASE_URL` point to the same dedicated recording deployment. Provide:

| Variable | Use |
| --- | --- |
| `RECORDING_COLD_START` | Set to `1` to opt in |
| `NEON_API_KEY` | Personal Neon API key for a Viewer user with access only to the recording project |
| `NEON_PROJECT_ID` | Dedicated recording Neon project ID |
| `NEON_ENDPOINT_ID` | Dedicated recording compute endpoint ID (`ep-…`) |

Keep the Neon API key in the staging service's Secrets, not in a command or checked-in file. Neon project-scoped API keys have Editor access, so use a personal key whose user's Neon access is limited to Viewer on this project. The check validates that the configured database hostname belongs to the selected Neon endpoint before making the health request. Run only the named test:

```
RECORDING_COLD_START=1 pnpm --filter @workspace/api-server exec tsx --test --test-name-pattern="opt-in staging cold-start" test/walkthrough-staging.test.js
```

The result prints `coldStartDurationMs` along with the time spent waiting for the endpoint to become idle before and after the request. A failed health response, unexpected environment, endpoint mismatch, or endpoint that does not return to idle fails the check. The five-minute idle window described above remains controlled by Neon; this check observes the endpoint state and does not change its settings.

## Record

Set the staging-only database and environment variables in the staging API service. Set the recording credentials and browser variables in the recorder's environment:

| Variable | Use |
| --- | --- |
| `RECORDING_ENVIRONMENT` | Must be `staging` |
| `RECORDING_DATABASE_URL` | Dedicated staging database connection used by both the staging API and fixture commands |
| `BASE_URL` | The approved staging site |
| `RECORDING_CASE_SNAP` | Dedicated SNAP case ID with the `WALKTHROUGH-` prefix |
| `RECORDING_CASE_MEDICAID` | Separate dedicated staging case ID with the `WALKTHROUGH-` prefix |
| `RECORDING_CASE_REFUSED` | Separate dedicated staging case ID with the `WALKTHROUGH-` prefix |
| `RECORDING_PARTNER_NAME` | Exact name of the staging partner with an active agreement |
| `RECORDING_JURISDICTION` | Jurisdiction recorded on the three cases |
| `RECORDING_CONSENT_DAYS` | Consent length in whole days, from 1 through 365 |
| `RECORDING_CASEWORKER_USER`, `RECORDING_CASEWORKER_PASS` | Dedicated caseworker account |
| `RECORDING_CASEWORKER_NAME` | Caseworker display name |
| `RECORDING_ADMIN_USER`, `RECORDING_ADMIN_PASS` | Dedicated administrator account |
| `RECORDING_ADMIN_NAME` | Administrator display name |
| `PW_PATH`, `OUT_DIR` | Optional Playwright module location and output folder |

Run setup and cleanup in the environment hosting the staging API so the commands and running service resolve the same `RECORDING_DATABASE_URL`. The database URL must be different from the normal `DATABASE_URL` and `NEON_DATABASE_URL` targets. Do not place database URLs or passwords in shell commands or checked-in files.

With those variables set and the pending staging report ID saved in `report-id.txt`, run:

```
set -e
node docs/videos/preflight.mjs
for v in caseworker person admin; do node docs/videos/record.mjs "$v"; done
```

Record the caseworker video first, then the person video. Starting a new caseworker recording clears `person-code.txt` before creating a fresh one; the person run consumes that one-time code. Other generated videos and captions are left alone.

Each run writes `<name>.mp4`, `<name>.jpg` (the title card, used as the poster), `<name>.vtt` (captions, offset for the 3.6 second title card), and `<name>.txt` (the narration, to proofread).

The page is recorded at 1024 by 496 and scaled up 1.25 times. Captions sit in a strip under the page. Each caption is at most 140 characters, so it fits two lines. A key moment dims everything but its target. Content that appears after a click stays on screen for 2.6 seconds.

## After recording

1. Watch each video, or sample frames at full size. Check that no caption covers or misdescribes the screen, and that nothing reads "undefined".
2. Run fixture cleanup in the staging API service environment:

   ```
   pnpm --filter @workspace/api-server recording:cleanup
   ```

   Cleanup revokes consent for the walkthrough partner on the three walkthrough cases, returns pending reports for those cases, disables only the two named non-owner `walkthrough.*` accounts, ends their sessions, and deletes only `report-id.txt` and `person-code.txt` from `OUT_DIR`. It writes audit entries and does not reset or truncate the database.
3. Copy the files to each site that shows them, under `public/videos/partner-change-reporting/`. Keep each video key (`person`, `caseworker`, or `admin`) associated with its title in the site's inventory. Re-encode to about 1.5 MB first (`-crf 28`, no sound), as the sites do for their other videos.
4. Update each site's video inventory, and any page copy that names a screen or a step.

## Verify the safety checks

Run `node --test docs/videos/recording-safety.test.mjs`. The tests verify that non-staging targets, ordinary case IDs, duplicate IDs, missing handoff files, unrelated report submissions, unrelated staff decisions, unverified person sessions, unrelated admin partner/account mutations, cross-origin writes, and unapproved write routes all fail closed loudly with explicit `RECORDING GUARD BLOCKED` errors. The recorder itself has not been run against a hosted service as part of these checks.

## When to record again

Record again when a screen the videos show changes, or when a tab, button or label they name is renamed. The videos show the pages as of the last run, so they go stale with the pages.
