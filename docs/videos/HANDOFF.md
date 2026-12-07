# Handoff: walkthrough videos (partner change reporting)

Written 7 December 2026 before the session was archived. Verified against the repo and the live database at that time.

## Agreements with the QC Platform session (session 01BtWjvXYcwuPfwEpGC94wUU)

- That session owns every QC Platform video, the `Nash0984/qc_platform` repo, and the two QC sections of `docs/video-inventory.md` in graham-oneill-website.
- It will not touch the live database, the demo accounts, report S-34, or this repo.
- It holds all recording until the owner picks which QC clips stay.
- It will not record the admin step of the partner app.
- Its recordings run only in disposable storage, with no live database.

## Repo and branch

- `Nash0984/partner-change-reporting`, branch `claude/video-engine`. `main` is at `e8295f2` (PR 21 merged).
- Owned files: `docs/videos/engine.mjs` (shared recorder), `beats.mjs` (all storyboards), `record.mjs` (CLI), `qc.py` (checker), `README.md` (runbook), `storyboards.md` (plan), this file.
- `graham-oneill-website`: PR 127 merged. Partner videos 01 to 03 are live on grahamoneill.com.
- `apsllccode`: PR 180 closed. Its tool-video re-recording exists only as a local stash. Nothing is published there.

## Live site (grahamoneill.com)

Published now, from PR 127: `01-send-a-report`, `02-your-consent`, `03-review-a-report`. Nothing else is published from this work.

## Live database: what this work changed

- Restored 7 active partner keys and 18 consents on the three starting cases (approved by the owner).
- `demo.caseworker`: ON. Turn OFF after any run.
- `demo.admin` and `demo.medicaid`: created, ON. Turn OFF after any run.
- Report S-34: stored by the Medicaid and partner run. The caseworker step was not run, so S-34 is still pending.
- Earlier sample reports S-29 to S-31: approved, in the live queue.

## Stopped mid-run

The live recording chain (Medicaid, partner, caseworker, person, refused, admin) was stopped after Medicaid and partner. Local copies: `scratchpad/live7/medicaid.mp4` and `partner.mp4`. Not recorded: caseworker, person, refused, admin.

The admin step adds a permanent partner ("Riverside Training Collaborative") and a staff account (`demo.newhire`). It needs owner approval before it runs live.

## Open decisions for the owner

1. Approve the admin video, which writes permanent sample data.
2. Turn off the three demo accounts when the run ends.
3. Confirm which of the 11 QC clips stay (QC session's decision).

## Plan (partner app)

Six videos, in viewing order, each answering one audience's question (see `storyboards.md`, "Why these videos"): Medicaid, send a month of SNAP hours, caseworker review, person's consent, refusals, oversight.

Not started: the four public tools, and the Policy Navigator (REST API, MCP server, signed-in roles).

## Known issues

- The admin video's copy uses "ends its sessions," which is jargon. Plain words are needed before publishing.
- The live Medicaid video needs QC before publishing.
- The writing check flagged two colon-led lists in captions. Reported, not changed.

## Tools

- `python3 docs/videos/qc.py <folder> <names...>`: checks format, caption length and wording, reading time, dead air, and that each target is outlined.
- Local test copies run against a local server on port 8787 with seeded data (`scratchpad/local.mjs`). Local and live results must not be mixed.
