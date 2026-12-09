import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  RecordingGuardError,
  createRecordingCasePolicy,
  validateRecordingSetup,
} from './recording-safety.mjs';

const recordScript = fileURLToPath(new URL('./record.mjs', import.meta.url));
const appOrigin = 'https://staging.example.test';
const caseIds = [
  'WALKTHROUGH-SNAP-01',
  'WALKTHROUGH-MEDICAID-01',
  'WALKTHROUGH-REFUSED-01',
];

function expectGuardError(fn, code) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof RecordingGuardError, `Expected RecordingGuardError, got ${err}`);
    assert.equal(err.code, code);
    assert.match(err.message, new RegExp(`^RECORDING GUARD BLOCKED \\[${code}\\]:`));
    return true;
  });
}

test('recording setup requires explicit staging, HTTPS, and three distinct walkthrough cases', () => {
  expectGuardError(
    () => validateRecordingSetup({ baseUrl: appOrigin, environment: 'production', caseIds }),
    'NON_STAGING_ENVIRONMENT',
  );
  expectGuardError(
    () => validateRecordingSetup({ baseUrl: '', environment: 'staging', caseIds }),
    'MISSING_BASE_URL',
  );
  expectGuardError(
    () => validateRecordingSetup({ baseUrl: 'not-a-url', environment: 'staging', caseIds }),
    'INVALID_BASE_URL',
  );
  expectGuardError(
    () => validateRecordingSetup({ baseUrl: 'https://user:pass@staging.example.test', environment: 'staging', caseIds }),
    'UNSAFE_BASE_URL',
  );
  expectGuardError(
    () => validateRecordingSetup({ baseUrl: 'http://staging.example.test', environment: 'staging', caseIds }),
    'INSECURE_BASE_URL',
  );
  expectGuardError(
    () => validateRecordingSetup({ baseUrl: appOrigin, environment: 'staging', caseIds: ['C-1001', ...caseIds.slice(1)] }),
    'INVALID_CASE_ID',
  );
  expectGuardError(
    () => validateRecordingSetup({ baseUrl: appOrigin, environment: 'staging', caseIds: [caseIds[0], caseIds[0], caseIds[2]] }),
    'DUPLICATE_CASE_IDS',
  );

  assert.deepEqual(
    validateRecordingSetup({ baseUrl: `${appOrigin}/`, environment: 'staging', caseIds }),
    { baseUrl: appOrigin, caseIds },
  );
  assert.equal(
    validateRecordingSetup({ baseUrl: 'http://127.0.0.1:4321', environment: 'staging', caseIds }).baseUrl,
    'http://127.0.0.1:4321',
  );
});

test('partner submissions can target only a dedicated walkthrough case', () => {
  const policy = createRecordingCasePolicy(caseIds);

  const allowed = policy.evaluateWriteRequest({
    method: 'POST',
    url: `${appOrigin}/v1/activity-certifications`,
    appOrigin,
    postData: JSON.stringify({ record: { clientCaseId: caseIds[0] } }),
  });
  assert.deepEqual(allowed, { mode: 'fetch', kind: 'submission', caseId: caseIds[0] });

  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/activity-certifications`,
      appOrigin,
      postData: JSON.stringify({ record: { clientCaseId: 'C-1001' } }),
    }),
    'UNAPPROVED_CASE',
  );
  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/exemption-claims`,
      appOrigin,
      postData: JSON.stringify({ record: { clientCaseId: 'C-1002' } }),
    }),
    'UNAPPROVED_CASE',
  );
});

test('staff decisions, access-code issuance, and staff consent revokes are restricted to walkthrough cases', () => {
  const policy = createRecordingCasePolicy(caseIds);
  policy.observeQueue([
    { id: 'S-1', clientCaseId: caseIds[0], status: 'pending' },
    { id: 'S-2', clientCaseId: 'C-1001', status: 'pending' },
    { id: 'S-3', clientCaseId: caseIds[0], status: 'approved' },
  ]);

  assert.deepEqual(
    policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/submissions/S-1/decision`,
      appOrigin,
      postData: JSON.stringify({ decision: 'approve' }),
    }),
    { mode: 'continue' },
  );
  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/submissions/S-2/decision`,
      appOrigin,
      postData: JSON.stringify({ decision: 'approve' }),
    }),
    'UNAPPROVED_REPORT_DECISION',
  );
  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/submissions/S-3/decision`,
      appOrigin,
      postData: JSON.stringify({ decision: 'approve' }),
    }),
    'UNAPPROVED_REPORT_DECISION',
  );

  assert.deepEqual(
    policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/people/${caseIds[0]}/access-code`,
      appOrigin,
      postData: '',
    }),
    { mode: 'continue' },
  );
  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/people/C-1001/access-code`,
      appOrigin,
      postData: '',
    }),
    'UNAPPROVED_CASE',
  );
  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/cases/C-1001/consents/revoke`,
      appOrigin,
      postData: JSON.stringify({ partnerId: 1 }),
    }),
    'UNAPPROVED_CASE',
  );
});

test('person consent changes require a verified session for an allowed case', () => {
  const policy = createRecordingCasePolicy(caseIds);

  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/person/consents`,
      appOrigin,
      postData: JSON.stringify({ partnerId: 1, endsOn: '2027-06-01' }),
    }),
    'UNVERIFIED_PERSON_SESSION',
  );
  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/person/sign-in`,
      appOrigin,
      postData: JSON.stringify({ caseId: 'C-1001', code: 'AAAA-BBBB-CCCC' }),
    }),
    'UNAPPROVED_CASE',
  );

  assert.deepEqual(
    policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/person/sign-in`,
      appOrigin,
      postData: JSON.stringify({ caseId: caseIds[0], code: 'AAAA-BBBB-CCCC' }),
    }),
    { mode: 'fetch', kind: 'person_sign_in' },
  );
  policy.setPersonCase(caseIds[0]);
  assert.deepEqual(
    policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/person/consents/revoke`,
      appOrigin,
      postData: JSON.stringify({ partnerId: 1 }),
    }),
    { mode: 'continue' },
  );
});

test('admin partner key and staff status mutations are scoped to records created during the recording', () => {
  const policy = createRecordingCasePolicy(caseIds);

  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/partners/1/keys/9/revoke`,
      appOrigin,
      postData: '',
    }),
    'UNAPPROVED_PARTNER_MUTATION',
  );
  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/users/real.caseworker/status`,
      appOrigin,
      postData: JSON.stringify({ active: false }),
    }),
    'UNAPPROVED_STAFF_MUTATION',
  );

  assert.deepEqual(
    policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/partners`,
      appOrigin,
      postData: JSON.stringify({ name: 'Walkthrough Org' }),
    }),
    { mode: 'fetch', kind: 'partner_create' },
  );
  policy.recordCreatedPartner(42);
  assert.deepEqual(
    policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/partners/42/keys/10/revoke`,
      appOrigin,
      postData: '',
    }),
    { mode: 'continue' },
  );

  assert.deepEqual(
    policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/users`,
      appOrigin,
      postData: JSON.stringify({ username: 'demo.newhire' }),
    }),
    { mode: 'fetch', kind: 'staff_user_create' },
  );
  policy.recordCreatedStaffUser('demo.newhire');
  assert.deepEqual(
    policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/users/demo.newhire/status`,
      appOrigin,
      postData: JSON.stringify({ active: false }),
    }),
    { mode: 'continue' },
  );
});

test('cross-origin writes, invalid JSON bodies, and unapproved write routes fail closed loudly', () => {
  const policy = createRecordingCasePolicy(caseIds);

  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: 'https://other.example.test/v1/activity-certifications',
      appOrigin,
      postData: JSON.stringify({ record: { clientCaseId: caseIds[0] } }),
    }),
    'CROSS_ORIGIN_WRITE',
  );
  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/activity-certifications`,
      appOrigin,
      postData: '{bad json',
    }),
    'INVALID_WRITE_BODY',
  );
  expectGuardError(
    () => policy.evaluateWriteRequest({
      method: 'POST',
      url: `${appOrigin}/v1/staff/cases/${caseIds[0]}/agency-records`,
      appOrigin,
      postData: JSON.stringify({ kind: 'hours', hours: 40 }),
    }),
    'UNAPPROVED_WRITE_ROUTE',
  );
});

test('record.mjs CLI fails closed loudly before launching Playwright on unsafe or incomplete setup', () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'walkthrough-guard-'));
  try {
    const missingEnv = spawnSync(process.execPath, [recordScript, 'partner'], {
      env: { PATH: process.env.PATH, OUT_DIR: tmpOut },
      encoding: 'utf8',
    });
    assert.equal(missingEnv.status, 1);
    assert.match(missingEnv.stderr, /=== RECORDING GUARD BLOCKED ===/);
    assert.match(missingEnv.stderr, /MISSING_REQUIRED_ENV/);

    const nonStaging = spawnSync(process.execPath, [recordScript, 'partner'], {
      env: {
        PATH: process.env.PATH,
        OUT_DIR: tmpOut,
        BASE_URL: appOrigin,
        RECORDING_ENVIRONMENT: 'production',
        RECORDING_CASE_SNAP: caseIds[0],
        RECORDING_CASE_MEDICAID: caseIds[1],
        RECORDING_CASE_REFUSED: caseIds[2],
      },
      encoding: 'utf8',
    });
    assert.equal(nonStaging.status, 1);
    assert.match(nonStaging.stderr, /=== RECORDING GUARD BLOCKED ===/);
    assert.match(nonStaging.stderr, /NON_STAGING_ENVIRONMENT/);

    const missingHandoff = spawnSync(process.execPath, [recordScript, 'person'], {
      env: {
        PATH: process.env.PATH,
        OUT_DIR: tmpOut,
        BASE_URL: appOrigin,
        RECORDING_ENVIRONMENT: 'staging',
        RECORDING_CASE_SNAP: caseIds[0],
        RECORDING_CASE_MEDICAID: caseIds[1],
        RECORDING_CASE_REFUSED: caseIds[2],
      },
      encoding: 'utf8',
    });
    assert.equal(missingHandoff.status, 1);
    assert.match(missingHandoff.stderr, /=== RECORDING GUARD BLOCKED ===/);
    assert.match(missingHandoff.stderr, /MISSING_HANDOFF_CODE/);
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});
