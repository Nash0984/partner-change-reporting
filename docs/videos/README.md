# Walkthrough videos

Three silent videos cover the person, caseworkers, and administrators. Record only against a dedicated staging environment with separate `WALKTHROUGH-*` cases and a pending report already submitted for the dedicated SNAP walkthrough case. Partner reports are submitted through the signed API, not through this website.

| File | Title | Role | Starts at | Ends when |
| --- | --- | --- | --- | --- |
| `person` | Choose who can send your information | The person | The consent page sign-in, with a staff-issued code | The person signs out after stopping and re-granting one organization |
| `caseworker` | Review a report and give a code | Caseworker | Staff sign in, with a pending report for the dedicated SNAP walkthrough case in `report-id.txt` | The caseworker gives a code and signs out |
| `admin` | Run the service | Admin | Staff sign in | Adds a partner and staff account, reads the audit log check, and signs out |

Run the linked videos in this order: `caseworker`, then `person`. Before running `caseworker`, submit a pending report for the dedicated SNAP walkthrough case through the signed partner API in staging and save its report ID in `report-id.txt` inside `OUT_DIR`. The caseworker run approves that report and saves the one-time code it issues (`person-code.txt`). The person run signs in with that code, so run it directly after the caseworker video. The `admin` video is a separate scenario and does not use the caseworker-issued person code.

## Before recording

1. Use a staging service backed by a staging database that contains only recording fixtures. Never point the recorder at a live service. The recorder has no default URL and refuses to run unless `RECORDING_ENVIRONMENT=staging`.
2. Provision three distinct staging-only cases. Their IDs must start with `WALKTHROUGH-`: one SNAP case with active partner consent and a pending report submitted via the signed API, plus two separate reserved staging case IDs required by the recording guard configuration.
3. Use the staging partner configured for walkthrough submissions. Do not copy a live partner key or create a browser-visible private key.
4. Create separate, non-owner staff accounts for the caseworker and administrator walkthroughs. Give each only the programs and role needed for its video. Set and store their passwords through the agency’s normal account process; pass them to the recorder through environment variables, never in command history or a checked-in file.
5. Confirm the staging service is running the version you intend to record. The recorder runs a fail-closed guard that stops immediately and loudly (`RECORDING GUARD BLOCKED [...]`, exit code 1) before any write can reach the server if:
   - `RECORDING_ENVIRONMENT` is not `staging`, `BASE_URL` is missing or insecure, or any case ID lacks the `WALKTHROUGH-` prefix;
   - a report submission, consent change, access-code issue, or staff approval targets a case outside the three configured walkthrough cases;
   - a partner key revocation or staff account status change targets a partner or staff user not created during that recording run;
   - a write request targets another site, sends invalid JSON, or hits an unapproved write route;
   - `caseworker` runs without `report-id.txt`, or `person` runs without `person-code.txt`.
6. Run the offline preflight before recording:

   ```
   node docs/videos/preflight.mjs
   ```

   It checks every video target and named page label against the authored `index.html` and `public/consent.html` files. It does not open a browser, sign in, call the API, or change data. The recorder runs the same check before opening Chromium and stops if any target is stale.
7. If the check fails, update the affected selector or spoken label in `beats.mjs` to match the current page source, then rerun the check. If a target page or action no longer exists, remove or rewrite that beat to describe a supported page; do not change the product page merely to satisfy an old caption. Do not record until the check passes.
8. Tools: Playwright with Chromium (`PW_PATH` points at its folder), ffmpeg built with libass, and the Inter font installed.

## Record

Set these environment variables in the workspace before recording:

| Variable | Use |
| --- | --- |
| `RECORDING_ENVIRONMENT` | Must be `staging` |
| `BASE_URL` | The approved staging site |
| `RECORDING_CASE_SNAP` | Dedicated SNAP case ID with the `WALKTHROUGH-` prefix |
| `RECORDING_CASE_MEDICAID` | Separate dedicated staging case ID with the `WALKTHROUGH-` prefix |
| `RECORDING_CASE_REFUSED` | Separate dedicated staging case ID with the `WALKTHROUGH-` prefix |
| `RECORDING_CASEWORKER_USER`, `RECORDING_CASEWORKER_PASS` | Dedicated caseworker account |
| `RECORDING_ADMIN_USER`, `RECORDING_ADMIN_PASS` | Dedicated administrator account |
| `PW_PATH`, `OUT_DIR` | Optional Playwright module location and output folder |

The case IDs must already exist in the approved staging database; the recorder does not create records. Use a password manager to generate account passwords, then store them in the workspace’s environment-variable settings. Do not put passwords in shell commands or checked-in files.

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
2. Sign in with the dedicated staging staff account and stop the walkthrough partner’s consent on the SNAP case. Return any remaining pending walkthrough reports. Do not reset or truncate the staging database as a cleanup shortcut.
3. Turn off the two dedicated recording staff accounts in Staff accounts. Revoke or remove any recording-only partner key through the staging admin page if the staging owner’s cleanup policy calls for it.
4. Delete `report-id.txt` and `person-code.txt` from the output folder after the recording run. The one-time code is sensitive even after use.
5. Copy the files to each site that shows them, under `public/videos/partner-change-reporting/`. Keep each video key (`person`, `caseworker`, or `admin`) associated with its title in the site's inventory. Re-encode to about 1.5 MB first (`-crf 28`, no sound), as the sites do for their other videos.
6. Update each site's video inventory, and any page copy that names a screen or a step.

## Verify the safety checks

Run `node --test docs/videos/recording-safety.test.mjs`. The tests verify that non-staging targets, ordinary case IDs, duplicate IDs, missing handoff files, unrelated report submissions, unrelated staff decisions, unverified person sessions, unrelated admin partner/account mutations, cross-origin writes, and unapproved write routes all fail closed loudly with explicit `RECORDING GUARD BLOCKED` errors. The recorder itself has not been run against a hosted service as part of these checks.

## When to record again

Record again when a screen the videos show changes, or when a tab, button or label they name is renamed. The videos show the pages as of the last run, so they go stale with the pages.
