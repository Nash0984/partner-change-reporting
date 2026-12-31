# Rule Figures Form Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or superpowers:subagent-driven-development to implement this plan task by task.

**Goal:** Staff copy a published rule and change its figures, dates and test cases in labeled fields.

**Architecture:** Pure functions in the browser read and change a package definition. A form renders them. The existing create and update calls save.

**Tech Stack:** React, TypeScript, USWDS classes, `node:test`, JSDOM, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-31-rule-figures-form-design.md`

## Global Constraints
- No server or database change.
- Version must be new. Rule key, family, program and jurisdiction are read-only.
- Money with unit `USD_CENTS` is typed and shown in dollars.
- Yes/no and choice constants in formulas are read-only.
- A formula the form cannot display makes the package read-only, with a message.
- Portal paths below are under `artifacts/partner-portal-jawn/src/`.
- Test command, in `artifacts/partner-portal-jawn`: `node --import tsx --test src/*.test.ts src/*.test.tsx`.

## Review Focus
1. Dollar input such as `2510.005`, `1,000` or blank is rejected. It is never rounded or saved as 0.
2. `if` nested inside `and` keeps brackets, so the sentence cannot be read two ways.
3. A scale denominator or divisor of 0 or less is rejected before saving.
4. Switching packages with the form open discards the previous package's values.
5. A failed save keeps everything staff typed.

---

### Task 1: Read and change a definition
**Files:** Create `ruleDefinition.ts`. Test `ruleDefinition.test.ts`.

**Produces:**
- `type Expression`, `type Field = {name; type: 'integer'|'boolean'|'enum'; unit; description; values?}`, `type Definition` (the 13 keys).
- `parseDefinition(value: unknown): Definition | null`. Null for an unknown `op`.
- `sentence(e: Expression, fields: Field[]): Part[]`, where `Part = {text: string} | {path: Path; unit: string; min?: number; value: number}`.
- `setNumber(d: Definition, output: string, path: Path, value: number): Definition`, with `type Path = string[]`.
- `parseAmount(text: string, unit: string): number | null`, `formatAmount(value: number, unit: string): string`.
- `nextDraft(d: Definition): Definition`. Blank `version`. Precedence plus 1 when `effectiveTo` is null.

- [ ] Write failing tests:
  - `parseAmount('2510','USD_CENTS') === 251000`; `'2,510.50'`, `'2510.005'` and `''` give null; `parseAmount('0','COUNT') === 0`; `'1.5'` for `COUNT` gives null.
  - `formatAmount(251000,'USD_CENTS') === '2510.00'`.
  - Every `op` (`fact const not and or add sub min max eq ne lt lte gt gte scale floor_div if`) yields a non-empty sentence.
  - `parseDefinition` with `op: 'pow'` returns null.
  - `setNumber` changes one number and leaves the input object unchanged.
  - `nextDraft` adds 1 to precedence only when `effectiveTo` is null, and keeps `expressions` deep-equal.
- [ ] Run; expect failure for the missing module.
- [ ] Implement.
- [ ] Run; expect pass. Commit.

### Task 2: The form
**Files:** Create `components/RuleFiguresForm.tsx`. Test `rule-figures-form.test.tsx`. Modify `api.ts` (`ApiError.details?: string[]`, set from the response).

**Consumes:** Task 1.

**Produces:** `RuleFiguresForm({initial, takenVersions, busy, submitLabel, onSave}: {initial: Definition; takenVersions: string[]; busy: boolean; submitLabel: string; onSave: (d: Definition) => Promise<string[]>})`. `onSave` returns error messages; empty means saved.

- [ ] Write failing tests:
  - Saving untouched values calls `onSave` with a definition deep-equal to `initial`.
  - Typing a new dollar figure changes only that constant.
  - A version in `takenVersions` shows "That version already exists." and does not call `onSave`.
  - Divisor `0` and amount `2510.005` show errors and do not call `onSave`.
  - Add a test case, fill it, save: it appears in `examples`. Remove it: it is gone.
  - `onSave` returning `['precedence is wrong']` shows that text and keeps typed values.
- [ ] Run; expect failure.
- [ ] Implement with `Field`, `Panel` and `Notice` from `components.tsx`. Every input has a visible label.
- [ ] Run; expect pass. Commit.

### Task 3: Wire into the rules page
**Files:** Modify `pages/TaxRulesPage.tsx`. Test `rule-figures-form.test.tsx`.

**Consumes:** `RuleFiguresForm`, `parseDefinition`, `nextDraft`, `api.createPolicyRulePackage`, `api.updatePolicyRulePackage`.

- [ ] Write failing tests with a stubbed `fetch`:
  - A published package shows "Copy to new draft"; saving sends `POST /v1/staff/vita/rule-packages`.
  - A draft shows the form; saving sends `PUT`.
  - "Edit draft package JSON" is absent.
  - An unreadable definition shows "This rule cannot be edited here yet." and no form.
  - The new-rule JSON box is inside a closed `<details>` whose summary reads "For developers: new rule package (JSON)".
- [ ] Run; expect failure.
- [ ] Implement. Key the form by package id so switching packages resets it.
- [ ] Run; expect pass. Commit.

### Task 4: Verify
- [ ] `bash scripts/verify.sh` on Node 26 passes.
- [ ] axe reports no violations on the form with a stubbed staff session.
- [ ] Push and update PR #119 with test counts.
