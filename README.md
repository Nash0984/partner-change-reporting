# Partner change reporting

A working API and staff console for community organizations that report changes to a benefits agency.

Live: https://partner-change-reporting.vercel.app · Spec: https://partner-change-reporting.vercel.app/openapi.json

All organizations, cases and keys are synthetic. The demo keys and the demo staff token are shown on the page so reviewers can use them.

## What it does

- A community organization sends certified employment and training hours (`POST /v1/activity-certifications`) or a time-limit exemption claim for an able-bodied adult without dependents (`POST /v1/exemption-claims`) with its own key in the `X-Partner-API-Key` header.
- The server runs each check in order and returns every result: rate limit (100 requests per key in any 60 seconds), key match by prefix and SHA-256 hash, active data sharing agreement, request shape, activity code or exemption basis, provider statement, case lookup, risk score.
- Accepted reports wait in a staff queue ordered by risk score. Staff approve or return each one. Approval writes a case ledger row and an audit log entry.
- The case ledger checks every benefit change against a documented cause and flags changes with no cause, changes never applied, and undocumented inputs.
- Activity codes: six E&T components from 7 CFR 273.7(e)(2), each cited to its paragraph, plus community service as unpaid work (7 CFR 273.24(a)(2)(iii)). Job search of 40 hours or more is flagged, because it counts toward the time limit only when under half the hours (7 CFR 273.24(a)(3)(iii)).
- Medicaid community engagement: a report with `"program": "medicaid"` uses the activities in 42 CFR 435.552(a) (`work`, `community_service`, `work_program`, `educational_program`) or the bases in 42 CFR 435.552(a)(4) and 435.554(c) (`half_time_education`, `former_foster_youth`, `indian`, `parent_or_caretaker`, `veteran_total_disability`, `medically_frail`, `complying_with_tanf_work_requirements`, `treatment_program`, `pregnant_or_postpartum`). A report with no `program` is SNAP. Medicaid hours count apart from SNAP hours in the compliance response, and an approved Medicaid report writes an audit entry but no SNAP ledger row.
- Exemption bases follow section 6(o)(3) of the Food and Nutrition Act (7 U.S.C. 2015(o)(3)) as amended by P.L. 119-21 section 10102(a). Claims for the removed homeless, veteran and former foster youth exceptions return 422 with the citation. 7 CFR 273.24(c) still lists them; the statute controls.

## Risk score

| Signal | Points |
|---|---|
| More than 20 reports from the organization in the last hour | 30 |
| More than 10 reports in the last hour | 15 |
| More than 160 hours | 25 |
| More than 80 hours | 10 |
| Case not in work requirement tracking | 20 |
| More than 3 organizations reported on the case in 30 days | 15 |

Bands: under 30 Standard, 30 to 59 Priority review, 60 and up Supervisor hold. The score orders the queue. Staff decide every report.

## Layout

- `server.js`: Render entry point. Connects to Neon Postgres and serves the API and console on `PORT`.
- `lib/server.js`: the `node:http` listener, so tests run it against PGlite.
- `api/index.js`: Vercel function, kept until Render is verified. Connects to Neon Postgres with `@neondatabase/serverless` 1.2.0.
- `lib/routes.js`: request handling. The database is passed in, so tests run the same code.
- `lib/rules.js`: program rules, risk weights, validation, ledger math. No database.
- `lib/store.js`: tables and the demo scenario. `POST /v1/staff/reset` restores it.
- `lib/openapi.js`: the OpenAPI 3.1 spec served at `/openapi.json`.
- `index.html`: the staff console and partner form. It calls the same API.
- `test/api.test.js`: 23 tests against an in-memory Postgres (PGlite 0.5.10).
- `test/rules.test.js`: 4 tests of the program rule lists and the spec, with no database.

## Run the tests

```
npm install
npm test
```

## License

Apache-2.0. See `LICENSE`.

## Deploy

Vercel project with two environment variables: `DATABASE_URL` (Neon connection string) and `STAFF_TOKEN`. `vercel.json` routes `/v1/*` and `/openapi.json` to the function.

## Limits

- Demo only. The staff token is public, so any visitor can approve reports or reset the data.
- Ledger dollar figures use one illustrative rule: each $1 of earned income lowers the benefit by $0.24.

## Deploy on Render

`render.yaml` defines one Node web service. Set `DATABASE_URL` (Neon connection string) and `STAFF_TOKEN` in the Render dashboard. The health check is `/openapi.json`.
