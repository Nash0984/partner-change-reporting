# Walkthrough videos

Six silent videos cover the partner organization, the person, caseworkers, and administrators. The linked walkthrough scenario follows one report using example case C-1001.

| File | Title | Role | Starts at | Ends when |
| --- | --- | --- | --- |
| `partner` | Send a report | Partner organization | The partner report page, no sign-in | The report is stored and waiting for staff |
| `person` | Choose who can send your information | The person | The consent page sign-in, with a staff-issued code | The person signs out after stopping and re-granting one organization |
| `caseworker` | Review a report and give a code | Caseworker | Staff sign in | The caseworker gives a code and signs out |
| `admin` | Run the service | Admin | Staff sign in | Adds a partner and staff account, reads the audit log check, and signs out |
| `medicaid` | Report Medicaid hours | Partner and Medicaid caseworker | Partner report page, then staff sign in | A Medicaid-only caseworker approves the report |
| `refused` | When a report is refused | Partner organization | Partner report page, no sign-in | The partner sees refusal reasons and a flagged accepted report |

Run the linked videos in this order: `partner`, `caseworker`, then `person`. The partner run saves the stored report id (`report-id.txt`). The caseworker run approves that report and saves the one-time code it issues (`person-code.txt`). The person run signs in with that one-use code, so run it directly after the caseworker video. The `admin`, `medicaid`, and `refused` videos are separate scenarios; they do not use the caseworker-issued person code.

## Before recording

1. Confirm the target URL serves the version you intend to record. Do not infer that from the URL alone.
2. Use only an environment and records expressly approved for recording. Check that the partner, consent, and caseworker records required by the walkthrough are available in that environment; do not assume they exist in a hosted database.
3. The caseworker walkthrough needs an account with SNAP and Medicaid access and a password that is not shown on screen. Create a dedicated recording account under Staff accounts, set its password at first sign-in, and pass `DEMO_CASEWORKER_USER` and `DEMO_CASEWORKER_PASS` in the environment.
4. Create a dedicated admin account and a Medicaid-only account. The admin video needs `DEMO_ADMIN_USER` and `DEMO_ADMIN_PASS`; the Medicaid video needs `DEMO_MEDICAID_USER` and `DEMO_MEDICAID_PASS`. These videos add and revoke a partner key, add and turn off a staff account, and submit reports; use only expressly approved records and environments.
5. Run the offline preflight before recording:

   ```
   node docs/videos/preflight.mjs
   ```

   It checks every video target and named page label against the authored `index.html` and `public/consent.html` files. It does not open a browser, sign in, call the API, or change data. The recorder runs the same check before opening Chromium and stops if any target is stale.
6. If the check fails, update the affected selector or spoken label in `beats.mjs` to match the current page source, then rerun the check. If a target page or action no longer exists, remove or rewrite that beat to describe a supported page; do not change the product page merely to satisfy an old caption. Do not record until the check passes.
7. Tools: Playwright with Chromium (`PW_PATH` points at its folder), ffmpeg built with libass, and the Inter font installed.

## Record

```
export PW_PATH=/path/to/playwright BASE_URL=https://partner-change-reporting.onrender.com OUT_DIR=/path/to/out/
export DEMO_CASEWORKER_USER=... DEMO_CASEWORKER_PASS=...
export DEMO_ADMIN_USER=... DEMO_ADMIN_PASS=...
export DEMO_MEDICAID_USER=... DEMO_MEDICAID_PASS=...
set -e
node docs/videos/preflight.mjs
for v in partner caseworker person admin medicaid refused; do node docs/videos/record.mjs "$v"; done
```

Each run writes `<name>.mp4`, `<name>.jpg` (the title card, used as the poster), `<name>.vtt` (captions, offset for the 3.6 second title card), and `<name>.txt` (the narration, to proofread).

The page is recorded at 1024 by 496 and scaled up 1.25 times. Captions sit in a strip under the page. Each caption is at most 140 characters, so it fits two lines. A key moment dims everything but its target. Content that appears after a click stays on screen for 2.6 seconds.

## After recording

1. Watch each video, or sample frames at full size. Check that no caption covers or misdescribes the screen, and that nothing reads "undefined".
2. Turn off the dedicated recording caseworker, admin, and Medicaid accounts if you created them for this run. Each run sends reports and may change consent, partner keys, and staff accounts, so record only in an environment where those changes are authorized.
3. Copy the files to each site that shows them, under `public/videos/partner-change-reporting/`. Keep each video key (`partner`, `person`, `caseworker`, `admin`, `medicaid`, or `refused`) associated with its title in the site's inventory. Re-encode to about 1.5 MB first (`-crf 28`, no sound), as the sites do for their other videos.
4. Update each site's video inventory, and any page copy that names a screen or a step.

## When to record again

Record again when a screen the videos show changes, or when a tab, button or label they name is renamed. The videos show the pages as of the last run, so they go stale with the pages.
