# Walkthrough videos

Three silent videos show the product to the three people who use it. They follow one report on sample case C-1001.

| File | Role | Starts at | Ends when |
| --- | --- | --- | --- |
| `partner` | Partner organization | The Send a report page, no sign-in | The report is stored and waiting for staff |
| `person` | The person | The consent page sign-in, with a staff-issued code | The person signs out after stopping and re-granting one organization |
| `caseworker` | Caseworker | The staff sign in | The caseworker gives a code and signs out |

Record them in this order, in one run. The partner run saves the stored report id (`report-id.txt`). The caseworker run approves exactly that report and saves the one-time code it issues (`person-code.txt`). The person run signs in with that code, which works once, so run it straight after.

## Before recording

1. The live site runs the latest `main`: `curl -s https://partner-change-reporting.onrender.com/ | grep -c "Earlier record, no details"` prints 1, and the Render deploy shows `live`.
2. The live database has the sample data: 7 active partner keys, 6 partners with an agreement, 3 tracked cases, and 6 active consents on C-1001 (check `partner_keys`, `partners`, `tracked_cases`, `partner_consents`). Without keys the partner form fails with HTTP 401. Without consents the consent page has nothing to show.
3. A demo caseworker exists with SNAP and Medicaid, signed in with a password that is not shown on screen. Create it under Staff accounts, set its password at first sign-in, and pass `DEMO_CASEWORKER_USER` and `DEMO_CASEWORKER_PASS` in the environment. Turn the account off when you finish.
4. Tools: Playwright with Chromium (`PW_PATH` points at its folder), ffmpeg built with libass, and the Inter font installed.
5. Every wording on screen matches the captions in `beats.mjs`: tab names, button names and field labels. Change the captions when the pages change.

## Record

```
export PW_PATH=/path/to/playwright BASE_URL=https://partner-change-reporting.onrender.com OUT_DIR=/path/to/out/
export DEMO_CASEWORKER_USER=... DEMO_CASEWORKER_PASS=...
for v in partner caseworker person; do node docs/videos/record.mjs $v; done
```

Each run writes `<name>.mp4`, `<name>.jpg` (the title card, used as the poster), `<name>.vtt` (captions, offset for the 3.6 second title card), and `<name>.txt` (the narration, to proofread).

The page is recorded at 1024 by 496 and scaled up 1.25 times. Captions sit in a strip under the page. Each caption is at most 140 characters, so it fits two lines. A key moment dims everything but its target. Content that appears after a click stays on screen for 2.6 seconds.

## After recording

1. Watch each video, or sample frames at full size. Check that no caption covers or misdescribes the screen, and that nothing reads "undefined".
2. Turn the demo caseworker off. Each run adds one sample report and re-grants Harbor Adult Education for six months, which is harmless on a sample site.
3. Copy the files to each site that shows them, under `public/videos/partner-change-reporting/`, named `01-send-a-report`, `02-your-consent` and `03-review-a-report`. Re-encode to about 1.5 MB first (`-crf 28`, no sound), as the sites do for their other videos.
4. Update each site's video inventory, and any page copy that names a screen or a step.

## When to record again

Record again when a screen the videos show changes, or when a tab, button or label they name is renamed. The videos show the pages as of the last run, so they go stale with the pages.
