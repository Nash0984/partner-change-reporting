---
name: Staff fact-entry controls
description: Owner direction for how staff enter rule-defined eligibility facts.
---

Staff should enter agency facts through labeled controls generated from the current rule-defined fields. Do not ask staff to type raw JSON or build a separate one-off form when a shared rule schema can drive the fields.

**Why:** The owner said the eligibility rules already define the data needed and the database should handle storage; staff should use a logical form for the actual casework.

**How to apply:** Reuse the same field schema for the staff UI and server-side validation. Keep the existing database persistence unless the owner separately changes that decision.
