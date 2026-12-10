---
name: Partner policy rules stay out of live Z3
description: Owner decision to keep partner-reporting policy rules in standard application code and database checks rather than live Z3
---

Do not move partner-reporting policy decisions (monthly SNAP/Medicaid work-requirement status, SNAP ledger math, partner activity/exemption validation, notice deadlines, consent date windows, active DSA checks, or staff role/program access) into live Z3 solver calls.

**Why:** On December 10, 2026, the owner reviewed the measured runtime cost (~1.1s per Z3 call with a 2-worker concurrency cap and 32-item queue) and the lack of real legal or audit benefit from running deterministic if/else checks, RBAC, and date math through a live theorem prover, and explicitly chose to drop Z3 for partner rules.

**How to apply:** Keep partner-reporting rules in fast, deterministic application code and PostgreSQL constraints. If stronger regulatory auditability is needed later for SNAP/Medicaid work-requirement rules, prefer dated rule metadata and citations (or publish-time checks) rather than live per-request Z3 calls.
