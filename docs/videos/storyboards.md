# Video plan: every role in every product

Status on 6 December 2026. Roles come from each product's code and configuration, not from memory. A video is "done" only when it is recorded on the real product, from sign-in to the end of the task, and polished (title card, caption strip, spotlight, end card).

## Totals

| Product | Roles | Videos done and polished | Videos to add or polish |
| --- | --- | --- | --- |
| Partner change reporting | 5 | 3 | 3 new |
| QC Platform | 18 (16 people, 2 connected systems) | 0 (11 older ones are not polished) | 11 to polish, 13 new, 1 explainer |
| Tax and Benefits Policy Navigator | public visitor plus 5 signed-in roles, plus API and MCP users | 0 | 15 new |
| Four public tools | public visitor | 0 (4 older ones are not polished) | 4 to polish |
| **All** | | **3** | **50** |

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

Eighteen roles in `settings/policy/base.json`. Recorded from a local copy with fixtures and virtual passkeys, so no hosted logins are needed. Every video starts at the sign-in screen.

| Role | What the role does | Video | Status |
| --- | --- | --- | --- |
| qc_reviewer | Conducts the independent review and records findings | Document and submit a case; work queue and evidence | 2 older videos, polish |
| qc_supervisor | Reviews, corrects and clears work | Inspect and clear a review | Older, polish |
| software_owner | Owns the instance, sees every workspace | Overview and workspace tours (01, 04 to 09) | 7 older, polish |
| qc_director | Approves transmittal to FNS, decides disputes, meets the 115-day limit | Transmit cleared reviews; decide a dispute | New |
| policy_staff | Finds policy causes of error, plans corrective action | Read the policy manual and plan a corrective action | Older (11), polish, plus new |
| trainer | Writes training lessons for another person to check | Write and submit a lesson | New |
| iee_supervisor | Sees error results for their team, signed in through the eligibility system | See my team's results | New |
| iee_worker | Sees error results for their own cases | See my results | New |
| county_staff | Receives error results for the local office; sees extra checks on cases waiting | Read results and extra checks | New |
| call_center_staff | Sees extra checks on waiting cases, to answer callers | Answer a caller using extra checks | New |
| fna_reviewer | Federal read-only reviewer | Read state files read-only | New |
| system_admin | Manages accounts and configuration; no case access | Create an account and set access | New |
| security_auditor | Reads and verifies the audit chain, including emergency access | Verify the audit chain | New |
| security_manager | Concurs in access changes; approves emergency access with the director | Approve an emergency access request | New |
| qa_contractor | Independent read-only look at configuration and test results | Read configuration read-only | New |
| qa_vendor | Audits finished QC reviews, records a score | Score a finished review | New |
| scan_center_transfer, service_adapter | Connected systems, no screens | One explainer: what connected systems send and cannot do | New |

Needs: confirm the local harness runs in this environment (Node, Python, database, Chromium). The existing recorder is `test/platform_video_recording.browser.ts` with `scripts/render_platform_videos.py`.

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
