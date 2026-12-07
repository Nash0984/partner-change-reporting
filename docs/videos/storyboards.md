# Video plan: every role in every product

Status on 6 December 2026. Roles come from each product's code and configuration, not from memory. A video is "done" only when it is recorded on the real product, from sign-in to the end of the task, and polished (title card, caption strip, spotlight, end card).

## Why these videos: audience, current event, order

A video earns its place when a named audience has a question this month and the product answers it. The hooks below are the ones the sites already state, so the videos stay consistent with the copy.

| Current event | Who asks | Question | Video, in viewing order |
| --- | --- | --- | --- |
| H.R. 1 (P.L. 119-21) puts more people under SNAP and Medicaid work rules; the Medicaid requirement applies from January 2027 | Employers, job programs, food pantries, workforce centers | How do we get our clients' hours to the agency? | Partner change reporting: **Report Medicaid hours**, then **Send a month of SNAP hours** |
| The same rules | Caseworkers and eligibility supervisors | How do we verify hours, and in which order do we work the queue? | **Review a report and give a code** |
| The same rules, plus consent and privacy | People affected, advocates, legal aid | Who can send my information, and can I stop it? | **Choose who can send your information** |
| Agencies are asked to take data from partners | Compliance, security and IT leads | What stops a bad or unauthorized report, and who can see what changed? | **What the system refuses, and why**; **Oversight: keys, accounts and the audit log** |
| H.R. 1 puts more people under work rules, so more people are asked for a medical exemption form | People asked for the form, providers, caseworkers | What is the least paperwork the rules require? | Medical exemption form checker (polish) |
| A State's SNAP payment error rate sets its share of benefit costs as early as fiscal year 2028 | QC reviewers, supervisors, directors, payment accuracy teams | How do we run reviews and sign-offs in one place? | Owned by the QC Platform session (qc_platform repo). Not in this plan. |
| Immigration status rules differ by program | Caseworkers, navigators, legal aid | Which programs can this person get? | Benefits by immigration status (polish) |
| Tax filing season | Families, tax site volunteers, SNAP outreach | What could this family get, from one set of answers? | Tax credits and SNAP screening (polish) |

Rules for the lineup:
- Each video answers one audience's question. A role with no audience asking a question this month does not get its own video.
- Do not repeat steps another video already shows. The Medicaid video starts from the product's Medicaid example and shows only what differs: the Medicaid activity list, the confirming contact, the noncompliance notice that moves a report to the top of the queue, and results shown as unknown before January 2027.
- QC Platform is owned by its own session in the qc_platform repo. Nothing in this plan records, polishes or lists QC clips.
- Navigator: lead with the public pages and the REST API and MCP videos. Signed-in roles come after, and only the ones an audience asks about (supervisor and owner).

## Totals

| Product | Roles | Videos done and polished | Videos to add or polish |
| --- | --- | --- | --- |
| Partner change reporting | 5 | 3 | 3 new |
| QC Platform | owned by the QC session | not counted here | not counted here |
| Tax and Benefits Policy Navigator | public visitor plus 5 signed-in roles, plus API and MCP users | 0 | 15 new |
| Four public tools | public visitor | 0 (4 older ones are not polished) | 4 to polish |
| **All** | | **3** | **about 35** |

## 1. Partner change reporting

Roles: partner organization (signs reports with a key), person (signs in with a staff-issued code), caseworker (SNAP, Medicaid or both), admin, and the owner, who is the first admin. Live site: https://partner-change-reporting.onrender.com.

| # | Video | Role | Starts at | Ends when | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Send a report | Partner | Send a report page | Report stored | Done |
| 2 | Choose who can send your information | Person | Consent sign-in with a code | Signs out | Done |
| 3 | Review a report and give a code | Caseworker (SNAP and Medicaid) | Staff sign in | Code given, signs out | Done |
| 4 | Run the service: partners, keys and staff | Admin | Staff sign in | Adds a partner and a staff account, reads the audit log check, signs out | New |
| 5 | Report Medicaid hours and exemptions | Partner, then a Medicaid-only caseworker | Send a report, then staff sign in | A Medicaid community service report with a confirming contact is approved by a caseworker who reviews only Medicaid | New |
| 6 | When a report is refused | Partner | Send a report | The partner sees each refusal and its reason: unknown key, no agreement, no consent, removed exemption | New |

Needs: a demo admin and a Medicaid-only demo caseworker, both created under Staff accounts and turned off after recording.

## 2. QC Platform

Owned by the QC Platform session in `Nash0984/qc_platform`. Not planned or recorded here.

## 3. Tax and Benefits Policy Navigator

Public pages need no login. Staff roles are `caseworker`, `reviewer`, `supervisor`, `owner` and `partner` (`src/policy_system/staff_auth.py`), signed in through Auth0 Universal Login. The Navigator is also used by software, through two more doors that need their own videos: the REST API under `/api/v1` and the MCP server.

| # | Video | Role | Where |
| --- | --- | --- | --- |
| 1 | Start here: what the Navigator does | Public | `/` and `/capabilities` |
| 2 | Ask a policy question | Public | `/chat` |
| 3 | Look up a rule | Public | `/navigator` |
| 4 | Compare years | Public | `/rule-map` |
| 5 | Check a household | Public | `/screener` |
| 6 | Propose a rule change | Public (draft) | `/studio` |
| 7 | Rule analysis | Public | `/analysis` |
| 8 | Review a document | Caseworker or reviewer | `/staff` |
| 9 | Supervise a review | Supervisor | `/staff` |
| 10 | Publish a rule change | Owner | `/studio` |
| 11 | Send a partner record | Partner | `/staff` |
| 12 | Developer onboarding: the route catalog, OpenAPI docs and registered MCP tools | Developer | `/developer` |
| 13 | Call the REST API | Developer | OpenAPI docs, then a household evaluation, a benefit cliff sweep and a grounded chat answer from `/api/v1` |
| 14 | Use the MCP server from an AI assistant | Developer with an AI client | The 13 tools (`search_living_policy_manual`, `evaluate_household_programs`, `ask_grounded_policy_navigator`, `analyze_joint_benefit_cliffs`, `generate_notice_draft`, `prorate_initial_snap`, `prove_snap_denial`, `verify_audit_hash_chain` and 5 more) and the `policy://manual/{jurisdiction}/{slug}` resource, over local stdio |
| 15 | Connect to the hosted MCP server | Developer | Streamable HTTP at `/mcp`, with Auth0 OAuth and the `policy:use` scope |

How 13 to 15 are recorded: the REST video is a browser recording of the OpenAPI docs and a terminal view of each call with its response. The MCP videos use the MCP Inspector, which is a browser UI, so they record like any other page. They list the tools, run three or four of them with real arguments, and read the resource. The hosted video also needs an Auth0 client registered for the `/mcp` address, because the Navigator offers no open client registration. A real AI assistant cannot be recorded here.

Needs: Auth0 test accounts for the five signed-in roles, or a local test mode with a stand-in sign-in. Videos 1 to 7 and 12 to 14 need nothing. Video 15 needs the hosted MCP endpoint turned on and a registered OAuth client.

## 4. The four public tools

Tax credits and benefits screening, benefits by immigration status, medical exemption form checker, plain language benefits glossary. One public role each. Polish the four existing videos. Both site repos keep their own copies, and the Applied Policy Systems build fails when `Tools.tsx` changes until its four tool videos are re-recorded.

## Order of work

1. Share the finishing code (cards, caption strip, spotlight) so every recorder uses it.
2. Partner change reporting videos 4 to 6.
3. The four public tools, in both site repos.
4. Policy Navigator videos 1 to 7 and 12 to 14: the public pages, the REST API and the MCP server over stdio.
5. QC Platform: polish the 11, then the 13 new role videos and the explainer.
6. Policy Navigator videos 8 to 11 and 15, once sign-in and the hosted MCP client are settled.

Each phase ends in a pull request. A merge publishes a site, so merges stay with the owner.
