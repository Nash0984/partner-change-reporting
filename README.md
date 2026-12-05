# Partner change reporting

A working API and staff console for community organizations that report changes to a benefits agency.

Live: https://partner-change-reporting.vercel.app · Spec: https://partner-change-reporting.vercel.app/openapi.json

The starting organizations, cases and keys are sample records for trying the system. The sample partners' private key seeds are shown on the page so anyone can sign as them. Staff sign in with their own accounts.

## What it does

- A community organization sends certified employment and training hours (`POST /v1/activity-certifications`) or a time-limit exemption claim (`POST /v1/exemption-claims`), signed with its own Ed25519 key. See Signed reports below.
- The server runs each check in order and returns every result: request signature, rate limit (100 requests per partner in any 60 seconds; unsigned or failed requests count per address), active data sharing agreement, record signature, person consent, request shape, activity code or exemption basis, provider statement, case lookup.
- Accepted reports wait in a staff queue. Reports on a case with a Medicaid noncompliance notice come first, nearest response deadline first: receipt counts as 5 days after the notice date, and the person has 30 days from receipt (42 CFR 435.558(a)(2), (c)(4)). The rest go oldest first. No score orders the queue. Staff approve or return each one. Approval writes a case ledger row and an audit log entry.
- The case ledger checks every benefit change against a documented cause and flags changes with no cause, changes never applied, and undocumented inputs.
- Activity codes: six E&T components from 7 CFR 273.7(e)(2), each cited to its paragraph, plus community service as unpaid work (7 CFR 273.24(a)(2)(iii)). Job search of 40 hours or more is flagged, because it counts toward the time limit only when under half the hours (7 CFR 273.24(a)(3)(iii)).
- Medicaid community engagement: a report with `"program": "medicaid"` uses the activities in 42 CFR 435.552(a) (`work`, `community_service`, `work_program`, `educational_program`) or the bases in 42 CFR 435.552(a)(4) and 435.554(c) (`half_time_education`, `former_foster_youth`, `indian`, `parent_or_caretaker`, `veteran_total_disability`, `medically_frail`, `complying_with_tanf_work_requirements`, `treatment_program`, `pregnant_or_postpartum`). A report with no `program` is SNAP. Medicaid hours count apart from SNAP hours in the compliance response, and an approved Medicaid report writes an audit entry but no SNAP ledger row.
- Exemption bases follow section 6(o)(3) of the Food and Nutrition Act (7 U.S.C. 2015(o)(3)) as amended by P.L. 119-21 section 10102(a). Claims for the removed homeless, veteran and former foster youth exceptions return 422 with the citation. 7 CFR 273.24(c) still lists them; the statute controls.

## Signed reports

- A partner is known only by its Ed25519 public keys (RFC 8032). Admins add partners and keys with `/v1/staff/partners`, `/v1/staff/partners/{partnerId}/keys` and `/v1/staff/partners/{partnerId}/keys/{keyId}/revoke`. A partner can hold 5 active keys, so a new one can be added before an old one is revoked. A revoked key is refused from the next request on and cannot be added back. A key's id is the hex SHA-256 of its SubjectPublicKeyInfo DER.
- Each request is signed under RFC 9421 HTTP Message Signatures with `alg="ed25519"`. The signature covers `"@method"`, `"@target-uri"` and, when there is a body, `"content-digest"` (RFC 9530, sha-256 over the exact body bytes). It carries `created`, `expires` (at most 300 seconds later), `keyid` and a `nonce` of 16 to 128 characters. A nonce is kept until its signature expires, so a captured request cannot be sent again. The signature base code is tested against the published RFC 9421 appendix B.2.6 Ed25519 example.
- The report itself travels as `{ "record": {...}, "signature": "..." }`: Ed25519 over the RFC 8785 JSON Canonicalization Scheme form of `record`, made with the same key (`canonicalize` 5.1.0, Apache-2.0, the implementation RFC 8785 lists). The record is stored exactly as signed, with its signature and key, so anyone with the partner's public key can check it later.
- A record may hold only the fields the agency asks for. Any other field is refused, so a report cannot carry a diagnosis or case notes.
- The API guide tab has a Node 22 script that sends a signed report. The page's own partner form signs in the browser with Web Crypto.

## Monthly results

- `GET /v1/staff/cases/{caseId}/months` gives each month's result for each program the staff member reviews: `met`, `short`, `exempt` (SNAP time-limit exception), `excluded` (Medicaid specified excluded individual) or `unknown` (no rule applies, such as Medicaid months before January 2027 under 42 CFR 435.559(a)).
- The agency's own data comes first, then approved partner records (42 CFR 435.557(b), (c)(1); 435.948; 7 CFR 273.24(l)). In order, a month is decided by: an agency exemption, Medicaid income of at least $580 a month ($7.25 times 80 hours, 42 CFR 435.552(a)(6)), the agency's own hours, an approved partner exemption, then agency and partner hours together. Every result lists the sources checked, in order, with the record ids each one found. Pending reports are counted but never used. SNAP job search (`JSS`) counts only when it makes up less than half the 80 hours; at 40 hours or more none of it counts, and the result says so (7 CFR 273.24(a)(3)(iii)).
- Staff see results and records for their own programs. An agency record with no program counts for both programs, so only staff who review both may add one.
- Agency records (`/v1/staff/cases/{caseId}/agency-records`) hold the agency's own hours, Medicaid income and exemptions, each with its source, such as State wage records.
- `GET /v1/staff/cases/{caseId}/months/{month}/record` gives the case record for one month. It holds the results, the agency records, the partner records with their signatures and key fingerprints, the consents and the audit entries. The interim final rule (91 FR 33348) asks for records "that can be produced for audit". Each export is itself logged.
- A partner report now covers one calendar month, because both programs count hours by month (7 CFR 273.24(a)(1)(i); 42 CFR 435.552(e)(2)). A Medicaid community service report names `confirmingContact`, who can confirm the hours (42 CFR 435.552(b)).
- Reports saved before the one-month rule may span two months. Their hours count in the month they start.
- Not built: checking a person's own statement against partner records for reasonable compatibility (42 CFR 435.952(b)). The service holds no statements from the person yet.

## The person's consent

- A partner may send or read reports on a case only while the person on it has said yes to that partner, and the yes is in effect today. Otherwise the partner gets 403 `CONSENT_REQUIRED`.
- No federal rule sets a consent form for partners. The design meets the three nearest: 42 CFR 431.306(d) (permission before the agency answers an outside source), 42 CFR 435.945(f) (notice before the agency obtains information from another source) and 7 CFR 273.2(f)(4) (disclose only what is needed; never reveal that the household gets SNAP).
- Each consent records the HL7 FHIR R5 Consent elements: the case (subject), the partner (grantee), the agency (controller), start and end dates, permit and purpose. It ends within 365 days, which the database also enforces. The person can stop it at any time. A newer yes to the same partner replaces the older one.
- Sign-in follows jawn_the_younger `src/auth/personAuth.js`. A staff member checks who the person is, in an office or on a call, and issues a one-time code with `POST /v1/staff/people/{caseId}/access-code`. The code is 12 characters with no look-alike letters, works once for 24 hours, and is stored as SHA-256. The person signs in at `/v1/person/sign-in` and gets the HttpOnly `person_session` cookie, which ends after 15 minutes idle or 60 minutes. Five wrong codes lock the case for 15 minutes.
- Before saying yes, the person reads a notice: what the partner may send, that the agency checks its own records first, that the partner is not told which benefits they get, how long the yes lasts and how to stop it, and that saying no does not change their benefits.
- Staff see every yes and stop on a case with `GET /v1/staff/cases/{caseId}/consents`, and stop a yes when the person asks by phone or in the office with `POST /v1/staff/cases/{caseId}/consents/revoke`. The notice tells the person they can stop by calling the agency, and the audit log names the staff member who did.
- The three starting cases have a yes to every partner with an agreement, so the page's partner form works on them.

## Staff accounts

- The first administrator is created once with `POST /v1/staff/owner-setup` and the `OWNER_SETUP_CODE` setting. The code stops working once an owner exists. An admin then creates the other accounts with `POST /v1/staff/users`, which returns a temporary password once. It lasts 24 hours and must be changed at first sign-in.
- Roles: `caseworker` reviews reports; `admin` also manages accounts and reads the audit log. Each account is assigned the programs it may review, `snap`, `medicaid` or both. The queue, decisions and the SNAP ledger follow those assignments.
- Passwords follow NIST SP 800-63B-4 section 3.1.1.2: at least 15 characters, no other composition rules, no forced changes, refused if they hold the username, display name or service name, long runs of one character, of letters or numbers in order or along a keyboard row, or one chunk repeated. New passwords are also checked against the Have I Been Pwned Pwned Passwords list through its k-anonymity range API: only the first 5 hex characters of the password's SHA-1 leave the server, with padding on. If the list cannot be read within 3 seconds, the change goes ahead and the audit entry records that the check was unavailable. They are normalized to Unicode NFKC and stored with scrypt at N=2^17, r=8, p=1 (OWASP Password Storage Cheat Sheet).
- An account locks after 100 failed sign-ins or wrong current passwords in a row (section 3.2.2), which ends its sessions. Another admin turns it back on, which gives a new temporary password. No admin can change their own account or the owner's this way. Keep a second admin account: if the owner is the only admin and gets locked, the fix is a database edit (`update staff_users set locked_at = null, failed_sign_ins = 0 where is_owner`). Sign-in and owner setup allow 20 tries per address per minute. Every failure gets the same answer.
- Sign-in sets the `staff_session` cookie: a 256-bit random token, HttpOnly, Secure, SameSite=Strict, stored only as its SHA-256. A session ends after 1 hour idle or 24 hours. Each sign-in gets a new token. Turning an account off or changing a password ends its sessions (OWASP ASVS 5.0 7.2.3, 7.2.4, 7.4.2).
- The shared staff token and the reset route are gone. Audit entries name the real staff member.

## Screens

- Two ways in for partners, after the Gravity Project SDOH Clinical Care IG 2.0.0 exchange patterns: the signed API for partners with their own systems ("Direct"), and the page's partner form for small partners ("Direct Light"). The form signs in the browser with Web Crypto, picks SNAP or Medicaid, switches its activity and exemption lists to the program, and asks for `confirmingContact` on Medicaid community service.
- Staff tabs: review queue with a program picker, case ledger, monthly results with agency records and the case record download, consent codes and each case's consents with a stop button, and, for admins only, the audit log, partners and keys, and staff accounts. Staff sign in with their own accounts; no shared token is on the page.
- `consent.html` is the person's page. They sign in with their case number and the code a staff member gave them, read the notice, see each yes with its end date, say yes to an organization for 3 months, 6 months or 1 year, and stop any yes. It builds every element with text only, never HTML from the server.
- Both pages target WCAG 2.1 Level AA. A State agency must meet it from April 26, 2027 under the ADA Title II rule (28 CFR 35.200(b)) and from May 11, 2027 under the HHS Section 504 rule (45 CFR 84.84(b)). It also covers the WCAG 2.0 Level AA that Section 508 adopts (36 CFR 1194, Appendix A, E205.4) and that 42 CFR 433.112(b)(12) points Medicaid systems to. What is built: labelled fields, the WAI-ARIA Authoring Practices tabs pattern (arrow keys, Home, End), status messages in live regions (WCAG 4.1.3), text and badges at 4.5:1 contrast or more and field borders at 3:1 or more (WCAG 1.4.3, 1.4.11).
- Both pages are served with `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` (OWASP Secure Headers Project), so no other site can frame the consent page's buttons.

## Audit log

- Every report, decision, sign-in, account change and refused key or session is written to the audit log in the same database transaction as the change. Entries hold who, what, when (UTC) and the client address, never a key, password or code (OWASP ASVS 5.0 16.2).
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
- `lib/store.js`: tables, and the starting partners, cases and ledger rows.
- `lib/partner-signatures.js`: partner keys, RFC 9421 request signatures, RFC 8785 record signatures and the partner admin routes.
- `lib/monthly-results.js`: monthly results for each program, agency records and the case record export.
- `lib/person-consent.js`: the person's consent, one-time codes and person sign-in.
- `lib/staff-accounts.js`: staff accounts, passwords, sessions and program access.
- `lib/audit-log.js`: audit entries, refused-change triggers, RFC 9162 tree roots and signed checkpoints.
- `lib/openapi.js`: the OpenAPI 3.1 spec served at `/openapi.json`.
- `index.html`: the staff console and partner form. It calls the same API.
- `consent.html`: the person's page to give or stop consent.
- `test/api.test.js`: tests of the API against an in-memory Postgres (PGlite 0.5.10).
- `test/audit-log.test.js`: tests of entry hashes, refused changes, tree roots and signed checkpoints.
- `test/partner-signatures.test.js`: the RFC 9421 test vector, signed requests, replays, tampering and key management.
- `test/partner-request.js`: test helper that signs a request as a partner would.
- `test/monthly-results.test.js`: tests of the result rules, agency records and the case record export.
- `test/person-consent.test.js`: tests of codes, person sign-in, consent and the partner consent check.
- `test/staff-accounts.test.js`: tests of owner setup, sign-in, password rules, lockout, session limits, roles and program access.
- `test/rules.test.js`: tests of the program rule lists and the spec, with no database.

## Run the tests

```
npm install
npm test
```

## License

Apache-2.0. See `LICENSE`.

## Deploy

Vercel project with these environment variables: `DATABASE_URL` (Neon connection string), `OWNER_SETUP_CODE` (at least 32 random characters, for example from `openssl rand -base64 32`; remove it once the owner is set up), and `AUDIT_CHECKPOINT_SIGNING_KEY` (an Ed25519 private key in PKCS #8 PEM form; without it no checkpoints are signed). Make the key with `openssl genpkey -algorithm ed25519`. The function creates or updates its tables on each cold start. `vercel.json` routes `/v1/*` and `/openapi.json` to the function.

## Limits

- The agency's own feed of noncompliance notice dates is not connected yet. The starting case C-1002 carries one.
- Ledger dollar figures use one illustrative rule: each $1 of earned income lowers the benefit by $0.24.

## Deploy on Render

`render.yaml` defines one Node web service. In the Render dashboard, set `DATABASE_URL` (Neon connection string), and `OWNER_SETUP_CODE` and `AUDIT_CHECKPOINT_SIGNING_KEY` as described under Deploy. The service creates or updates its tables before the first request. The health check is `/openapi.json`.
