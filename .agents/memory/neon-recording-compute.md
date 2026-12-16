---
name: Neon recording compute policy
description: The linked recording branch's Free-plan suspension behavior and the requirement to let it idle between sessions
---

The recording branch is on Neon Free. Its `suspend_timeout_seconds` value of `0` means the plan default: the compute suspends after five idle minutes. Free does not support a custom timeout. Keep the dedicated staging database and preserve on-demand connections for API requests and fixture setup/cleanup. Scheduled API database jobs must not run in recording mode because recurring queries prevent idle suspension.

**Why:** Neon documents the Free-plan limit and default; recurring maintenance and optional health reporting were querying more frequently than the idle window.

**How to apply:** Do not retry a custom timeout on Free. Keep `RECORDING_ENVIRONMENT=staging` confined to the dedicated staging service, and recheck Neon’s plan controls before changing this policy.
