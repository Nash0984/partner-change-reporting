// Program rule lists, checked without a database.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MEDICAID_ACTIVITIES, MEDICAID_EXEMPTION_BASES, EXEMPTION_BASES, programOf, validateActivity, validateExemption } from '../src/partner-reporting/rules.js';
import { openApiSpec } from '../src/partner-reporting/openapi.js';

test('every Medicaid code cites 42 CFR 435.552 or 435.554 and is claimable', () => {
  for (const item of [...MEDICAID_ACTIVITIES, ...MEDICAID_EXEMPTION_BASES]) assert.match(item.citation, /^42 CFR 435\.55[24]/, item.code ?? item.id);
  assert.ok(MEDICAID_EXEMPTION_BASES.every((basis) => basis.claimable));
});

test('the bases P.L. 119-21 removed from SNAP are not Medicaid bases either', () => {
  const removed = EXEMPTION_BASES.filter((basis) => !basis.claimable).map((basis) => basis.id);
  assert.deepEqual(removed, ['homeless', 'veteran', 'former_foster_youth']);
  // Former foster youth is its own Medicaid exclusion (42 CFR 435.554(c)(1)); the other two are not.
  assert.deepEqual(MEDICAID_EXEMPTION_BASES.filter((basis) => removed.includes(basis.id)).map((basis) => basis.id), ['former_foster_youth']);
});

test('a report with no program is SNAP, and an unknown program is a field problem', () => {
  assert.equal(programOf({}), 'snap');
  assert.equal(programOf({ program: 'medicaid' }), 'medicaid');
  const base = { clientCaseId: 'C-1', certifyingOfficialName: 'A', certifyingOfficialTitle: 'B' };
  assert.ok(validateActivity({ ...base, program: 'tanf', activityTypeCode: 'work', hoursCertified: 1, activityStartDate: '2026-11-01', activityEndDate: '2026-11-02' })
    .some((problem) => problem.startsWith('program must be')));
  assert.deepEqual(validateExemption({ ...base, program: 'medicaid', exemptionBasis: 'indian', appliesFrom: '2026-11-01' }), []);
});

test('the spec lists both programs and every Medicaid code', () => {
  const schemas = openApiSpec('http://test').components.schemas;
  assert.deepEqual(schemas.ActivityCertification.properties.program.enum, ['snap', 'medicaid']);
  for (const { code } of MEDICAID_ACTIVITIES) assert.ok(schemas.ActivityCertification.properties.activityTypeCode.enum.includes(code), code);
  for (const { id } of MEDICAID_EXEMPTION_BASES) assert.ok(schemas.ExemptionClaim.properties.exemptionBasis.enum.includes(id), id);
});

test('a record with fields the agency does not take is refused, so no diagnosis or case note can ride along', () => {
  const base = { clientCaseId: 'C-1', certifyingOfficialName: 'A', certifyingOfficialTitle: 'B' };
  const activity = { ...base, activityTypeCode: 'WEX', hoursCertified: 1, activityStartDate: '2026-11-01', activityEndDate: '2026-11-02' };
  assert.deepEqual(validateActivity(activity), []);
  assert.ok(validateActivity({ ...activity, diagnosis: 'x' }).some((p) => p.includes('diagnosis')));
  assert.ok(validateExemption({ ...base, exemptionBasis: 'indian', program: 'medicaid', appliesFrom: '2026-11-01', notes: 'x' }).some((p) => p.includes('notes')));
  const spec = openApiSpec('http://test').components.schemas;
  assert.equal(spec.ActivityCertification.additionalProperties, false);
  assert.equal(spec.ExemptionClaim.additionalProperties, false);
});
