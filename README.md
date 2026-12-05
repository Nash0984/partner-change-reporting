# Partner change reporting

A working API and staff console for community organizations that report changes to a benefits agency.

Live: https://partner-change-reporting.vercel.app · Spec: https://partner-change-reporting.vercel.app/openapi.json

The starting organizations, cases and keys are sample records for trying the system. Their keys and the staff token are shown on the page.

## What it does

- A community organization sends certified employment and training hours (`POST /v1/activity-certifications`) or a time-limit exemption claim for an able-bodied adult without dependents (`POST /v1/exemption-claims`) with its own key in the `X-Partner-API-Key` header.
- The server runs each check in order and returns every result: rate limit (100 requests per key in any 60 seconds), key match by prefix and SHA-256 hash, active data sharing agreement, request shape, activity code or exemption basis, provider statement, case lookup.
- Accepted reports wait in a staff queue. Reports on a case with a Medicaid noncompliance notice come first, nearest response deadline first: receipt counts as 5 days after the notice date, and the person has 30 days from receipt (42 CFR 435.558(a)(2), (c)(4)). The rest go oldest first. No score orders the queue. Staff approve or return each one. Approval writes a case ledger row and an audit log entry.
- The case ledger checks every benefit change against a documented cause and flags changes with no cause, changes never applied, and undocumented inputs.
- Activity codes: six E&T components from 7 CFR 273.7(e)(2), each cited to its paragraph, plus community service as unpaid work (7 CFR 273.24(a)(2)(iii)). Job search of 40 hours or more is flagged, because it counts toward the time limit only when under half the hours (7 CFR 273.24(a)(3)(iii)).
- Medicaid community engagement: a report with `"program": "medicaid"` uses the activities in 42 CFR 435.552(a) (`work`, `community_service`, `work_program`, `educational_program`) or the bases in 42 CFR 435.552(a)(4) and 435.554(c) (`half_time_education`, `former_foster_youth`, `indian`, `parent_or_caretaker`, `veteran_total_disability`, `medically_frail`, `complying_with_tanf_work_requirements`, `treatment_program`, `pregnant_or_postpartum`). A report with no `program` is SNAP. Medicaid hours count apart from SNAP hours in the compliance response, and an approved Medicaid report writes an audit entry but no SNAP ledger row.
- Exemption bases follow section 6(o)(3) of the Food and Nutrition Act (7 U.S.C. 2015(o)(3)) as amended by P.L. 119-21 section 10102(a). Claims for the removed homeless, veteran and former foster youth exceptions return 422 with the citation. 7 CFR 273.24(c) still lists them; the statute controls.

## Audit log

- Every report, decision, reset and refused key or staff token is written to the audit log in the same database transaction as the change. Entries hold who, what, when (UTC) and the client address, never a key, password or code (OWASP ASVS 5.0 16.2).
- Each entry gets a leaf hash under RFC 9162 section 2.1.1: SHA-256 over the byte 0x00 and the entry's text. The entry text is the Postgres `jsonb_build_object` text of `id`, `at` (UTC, microseconds), `actor`, `action` and `detail`.
- Database triggers refuse any UPDATE, DELETE or TRUNCATE on the audit log and on the signed checkpoints. The staff reset keeps the log and adds an entry.
- Once a day the service signs a checkpoint in the C2SP tlog-checkpoint format: origin, entry count and the RFC 9162 tree root, signed as a C2SP signed note with Ed25519. `GET /v1/audit-log/checkpoint` serves the latest one in public, so people outside the agency can keep copies. A checkpoint covers the longest run of entries, from the first, that are all more than one minute old. The origin line is `partner-change-reporting/audit-log/` and the first 16 hex characters of SHA-256 over the raw public key, so it never depends on the address a request used. The database allows one checkpoint per UTC day. The staff recheck reads the root from the signed note and verifies its signature, never the stored copy alone.
- `GET /v1/staff/audit` rechecks every entry hash and the latest checkpoint's root. A changed entry, or a rewritten hash, shows up there.
- Records are kept at least as long as 42 CFR 431.17(c)(1) (case active plus 3 years) and 7 CFR 272.1(f) (3 years from the month made) require. Nothing deletes them.

## Layout

- `server.js`: Render entry point. Connects to Neon Postgres and serves the API and console on `PORT`.
- `lib/server.js`: the `node:http` listener, so tests run it against PGlite.
- `api/index.js`: Vercel function, kept until Render is verified. Connects to Neon Postgres with `@neondatabase/serverless` 1.2.0.
- `lib/routes.js`: request handling. The database is passed in, so tests run the same code.
- `lib/rules.js`: program rules, validation, ledger math. No database.
- `lib/store.js`: tables, and the starting partners, cases and ledger rows. `POST /v1/staff/reset` restores them.
- `lib/audit-log.js`: audit entries, refused-change triggers, RFC 9162 tree roots and signed checkpoints.
- `lib/openapi.js`: the OpenAPI 3.1 spec served at `/openapi.json`.
- `index.html`: the staff console and partner form. It calls the same API.
- `test/api.test.js`: tests of the API against an in-memory Postgres (PGlite 0.5.10).
- `test/audit-log.test.js`: tests of entry hashes, refused changes, tree roots and signed checkpoints.
- `test/rules.test.js`: tests of the program rule lists and the spec, with no database.

## Run the tests

```
npm install
npm test
```

## License

Apache-2.0. See `LICENSE`.

## Deploy

Vercel project with these environment variables: `DATABASE_URL` (Neon connection string), `STAFF_TOKEN`, and `AUDIT_CHECKPOINT_SIGNING_KEY` (an Ed25519 private key in PKCS #8 PEM form; without it no checkpoints are signed). Make the key with `openssl genpkey -algorithm ed25519`. The function creates or updates its tables on each cold start. `vercel.json` routes `/v1/*` and `/openapi.json` to the function.

## Limits

- The staff token is shown on the page, so any visitor can approve reports or reset the reports and ledger. Staff accounts replace it in the next stage.
- The agency's own feed of noncompliance notice dates is not connected yet. The starting case C-1002 carries one.
- Ledger dollar figures use one illustrative rule: each $1 of earned income lowers the benefit by $0.24.

## Deploy on Render

`render.yaml` defines one Node web service. Set `DATABASE_URL` (Neon connection string) and `STAFF_TOKEN` in the Render dashboard. The health check is `/openapi.json`.
