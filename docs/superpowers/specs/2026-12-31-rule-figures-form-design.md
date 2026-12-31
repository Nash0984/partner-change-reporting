# Rule figures form (stage 1 of 2)

## Purpose
Staff update tax and policy rule figures in labeled fields. `AGENTS.md` forbids asking staff for raw JSON.

## Goals
- Copy a published rule package into a new draft.
- Edit its version, dates, precedence, figures and test cases in labeled fields.
- Read each formula as a plain sentence.

## Non-goals
- Building or restructuring formulas (stage 2).
- Adding or removing facts and outputs (stage 2).
- Changes to the server, database or approval steps.

## Approaches
| Approach | Trade-off |
|---|---|
| Form built from the package definition in the browser (picked) | No server change. Stage 2 reuses the form. |
| New server endpoint that accepts figure changes only | Stricter limit on edits, but adds API and tests that stage 2 replaces. |
| Spreadsheet upload | Familiar to staff, but needs a file format and gives weaker field errors. |

The owner picked stages: figures first, then full rule writing.

## Design
1. A published package gets a "Copy to new draft" button.
2. The new draft form has these parts:
   - Name, version, start date and end date are editable. Version must be new.
   - Rule key, family, program and jurisdiction are read-only.
   - Each formula appears as a sentence, such as "eligible when monthly income is at most [2,510]".
   - Every number in a formula is an input, including scale fractions and divisors.
   - Yes/no and choice constants in formulas are read-only in stage 1.
   - Test cases use one field per fact and expected result. Staff can add and remove cases.
3. The same form edits an existing draft. It replaces the "Edit draft package JSON" box.
4. Saving uses the existing create and update calls. The server validation errors appear above the form.
5. Sources, Z3 checks, approval and publishing stay as they are.

## Precedence
Publishing refuses 2 published packages with overlapping dates and equal precedence. Among matching dates, the highest precedence wins. When the copied rule has no end date, the form prefills its precedence plus 1 and explains why. Staff can change it.

## Proposed calls
- The "Create a new draft rule package" JSON box stays until stage 2. It moves into a closed section labeled for developers. Removing it now would leave no way to create a new rule.
- Money in cents units is typed and shown in dollars.
- A formula part the form cannot display makes the package read-only, with a message.

## Tests
- Copying keeps every formula unchanged when no figure is edited.
- Changing one figure changes only that number.
- Each formula operator renders as a sentence.
- Invalid numbers and a reused version show errors.
- Web tests, typecheck, lint and an axe scan of the form pass.
