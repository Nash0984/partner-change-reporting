// Live Z3 public (no-sign-in) multi-benefit & individual-program screening,
// direct application submission, case profile handoff, PII redaction, and
// staff program-scope isolation.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { handle } from '../src/partner-reporting/routes.js';
import { resetDemo } from '../src/partner-reporting/store.js';

let pg;
let q;
const env = { OWNER_SETUP_CODE: crypto.randomBytes(24).toString('hex'), PUBLIC_ORIGIN: 'https://portal.test' };
let adminCookie;
let snapOnlyCookie;

async function call(method, path, body, cookie) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  return handle({ method, path, body, headers, ip: '127.0.0.1' }, q, env);
}

before(async () => {
  pg = new PGlite();
  q = async (text, params = []) => (await pg.query(text, params)).rows;
  q.tx = (statements) =>
    pg.transaction(async (tx) => {
      const out = [];
      for (const [text, params = []] of statements) out.push((await tx.query(text, params)).rows);
      return out;
    });
  await resetDemo(q);

  const setup = await call('POST', '/v1/staff/owner-setup', {
    code: env.OWNER_SETUP_CODE,
    username: 'director',
    displayName: 'Program Director',
    password: 'correct horse battery staple app',
  });
  assert.equal(setup.status, 201);
  adminCookie = setup.headers['Set-Cookie'].split(';')[0];

  const cw = await call('POST', '/v1/staff/users', {
    username: 'snapworker',
    displayName: 'SNAP Worker',
    role: 'caseworker',
    programs: ['snap'],
  }, adminCookie);
  assert.equal(cw.status, 201);
  const signIn = await call('POST', '/v1/staff/sign-in', {
    username: 'snapworker',
    password: cw.body.temporaryPassword,
  });
  assert.equal(signIn.status, 200);
  const tempCookie = signIn.headers['Set-Cookie'].split(';')[0];
  const changePw = await call('POST', '/v1/staff/password', {
    currentPassword: cw.body.temporaryPassword,
    newPassword: 'amber forest river lantern quiet',
  }, tempCookie);
  assert.equal(changePw.status, 200);
  snapOnlyCookie = tempCookie;
});

after(async () => {
  if (pg) await pg.close();
});

test('public no-sign-in multi-benefit screening runs live Z3 without authentication', async () => {
  const res = await call('POST', '/v1/public/eligibility-screen', {
    profile: {
      jurisdictionCode: 'US-PA-PHL',
      householdSize: 2,
      applicantAge: 34,
      monthlyEarnedIncome: 1200,
      monthlyUnearnedIncome: 0,
      countableResources: 500,
      hasMinorChild: true,
      qualifyingChildren: 1,
      isPhiladelphiaResident: true,
      isOwnerOccupied: true,
    },
    programCodes: ['MEDICAID', 'SNAP', 'PHL_CITY_ID', 'PHL_HOMESTEAD'],
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.evaluatedCount, 4);
  assert.equal(res.body.eligibleCount, 4);
  for (const item of res.body.results) {
    assert.equal(item.outcome, 'eligible');
    assert.equal(item.z3Verified, true);
  }
});

test('public direct application persists, syncs case profile for staff ex parte review, redacts PII in audit, and isolates staff program scope', async () => {
  // Unauthenticated access to staff applications list is refused
  const unauth = await call('GET', '/v1/staff/applications');
  assert.equal(unauth.status, 401);

  // Submit a Medicaid-only single-program public application
  const medicaidApp = await call('POST', '/v1/public/applications', {
    applicationKind: 'single_program',
    selectedPrograms: ['MEDICAID'],
    profile: {
      jurisdictionCode: 'US-PA',
      householdSize: 1,
      applicantAge: 29,
      monthlyEarnedIncome: 1100,
      monthlyUnearnedIncome: 0,
      countableResources: 200,
    },
    applicantName: 'Jordan Example',
    preferredContactMethod: 'email',
    contactValue: 'jordan@example.invalid',
    attestationAccepted: true,
    attestationSignedBy: 'Jordan Example',
  });
  assert.equal(medicaidApp.status, 201);
  assert.match(medicaidApp.body.application.id, /^BA-\d+$/);
  assert.match(medicaidApp.body.application.caseId, /^APP-\d{8}-[A-F0-9]{6}$/);

  // Submit a multi-benefit (SNAP + MEDICAID) public application
  const multiApp = await call('POST', '/v1/public/applications', {
    applicationKind: 'multi_benefit',
    selectedPrograms: ['SNAP', 'MEDICAID'],
    profile: {
      jurisdictionCode: 'US-PA-PHL',
      householdSize: 2,
      applicantAge: 34,
      monthlyEarnedIncome: 1200,
      monthlyUnearnedIncome: 0,
      countableResources: 500,
      hasMinorChild: true,
      qualifyingChildren: 1,
    },
    applicantName: 'Taylor Applicant',
    preferredContactMethod: 'phone',
    contactValue: '215-555-0199',
    attestationAccepted: true,
    attestationSignedBy: 'Taylor Applicant',
  });
  assert.equal(multiApp.status, 201);
  const multiCaseId = multiApp.body.application.caseId;

  // Admin sees both applications with all selected programs
  const adminList = await call('GET', '/v1/staff/applications', null, adminCookie);
  assert.equal(adminList.status, 200);
  assert.equal(adminList.body.applications.length, 2);

  // SNAP-only caseworker sees only the multi-benefit application, filtered to SNAP only
  const snapList = await call('GET', '/v1/staff/applications', null, snapOnlyCookie);
  assert.equal(snapList.status, 200);
  assert.equal(snapList.body.applications.length, 1);
  assert.equal(snapList.body.applications[0].caseId, multiCaseId);
  assert.deepEqual(snapList.body.applications[0].selectedPrograms, ['SNAP']);

  // Case eligibility profile was synced automatically — staff can run Z3 ex parte renewal with zero re-entry
  const exParte = await call('POST', `/v1/staff/cases/${encodeURIComponent(multiCaseId)}/ex-parte-renewal`, {
    programCode: 'SNAP',
  }, snapOnlyCookie);
  assert.equal(exParte.status, 200);
  assert.equal(exParte.body.determination.outcome, 'eligible');
  assert.equal(exParte.body.determination.z3Proof.proofVerified, true);

  // Audit log must not contain applicant name or contact value
  const auditRows = await q(`select detail::text as detail from audit_log where action = 'PUBLIC_APPLICATION_SUBMITTED'`);
  assert.equal(auditRows.length, 2);
  for (const row of auditRows) {
    assert.ok(!row.detail.includes('Jordan Example'));
    assert.ok(!row.detail.includes('jordan@example.invalid'));
    assert.ok(!row.detail.includes('Taylor Applicant'));
    assert.ok(!row.detail.includes('215-555-0199'));
  }
});

test('white-label instance jurisdiction lock isolates catalog, screening, applications, and staff endpoints', async () => {
  const mdEnv = { ...env, AGENCY_JURISDICTION: 'US-MD', AGENCY_NAME: 'Maryland DHS' };
  const callMd = (method, path, body, cookie) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    return handle({ method, path, body, headers, ip: '127.0.0.1' }, q, mdEnv);
  };

  // Catalog on a Maryland instance only exposes US-MD and excludes Philadelphia/California programs
  const catalog = await callMd('GET', '/v1/eligibility/programs');
  assert.equal(catalog.status, 200);
  assert.equal(catalog.body.instanceScope.locked, true);
  assert.equal(catalog.body.instanceScope.jurisdictionCode, 'US-MD');
  assert.equal(catalog.body.instanceScope.agencyName, 'Maryland DHS');
  assert.deepEqual(catalog.body.jurisdictions.map((j) => j.code), ['US-MD']);
  assert.ok(!catalog.body.programs.some((p) => p.code === 'PHL_CITY_ID'));
  assert.ok(!catalog.body.programs.some((p) => p.code === 'PHL_HOMESTEAD'));
  assert.ok(catalog.body.programs.some((p) => p.code === 'MEDICAID'));

  // Screening for another jurisdiction (US-PA-PHL) on a Maryland instance is refused with 422
  const wrongJurisdiction = await callMd('POST', '/v1/public/eligibility-screen', {
    profile: { jurisdictionCode: 'US-PA-PHL', householdSize: 1, applicantAge: 30, monthlyEarnedIncome: 1000, monthlyUnearnedIncome: 0, countableResources: 0 },
  });
  assert.equal(wrongJurisdiction.status, 422);

  // Applying for a Philadelphia-only program on a Maryland instance is refused with 422
  const wrongProgram = await callMd('POST', '/v1/public/applications', {
    applicationKind: 'single_program',
    selectedPrograms: ['PHL_CITY_ID'],
    profile: { jurisdictionCode: 'US-MD', householdSize: 1, applicantAge: 30, monthlyEarnedIncome: 1000, monthlyUnearnedIncome: 0, countableResources: 0 },
    applicantName: 'Morgan Maryland',
    preferredContactMethod: 'email',
    contactValue: 'morgan@example.invalid',
    attestationAccepted: true,
    attestationSignedBy: 'Morgan Maryland',
  });
  assert.equal(wrongProgram.status, 422);

  // Env-locked instance cannot be unlocked via PUT /v1/staff/instance-scope
  const envLockedUpdate = await callMd('PUT', '/v1/staff/instance-scope', {
    jurisdictionCode: null,
    agencyName: null,
  }, adminCookie);
  assert.equal(envLockedUpdate.status, 409);

  // On an env-unlocked instance, admin can lock/unlock jurisdiction scope via database settings
  const dbLock = await call('PUT', '/v1/staff/instance-scope', {
    jurisdictionCode: 'US-PA-PHL',
    agencyName: 'City of Philadelphia Benefits',
  }, adminCookie);
  assert.equal(dbLock.status, 200);
  assert.equal(dbLock.body.instanceScope.jurisdictionCode, 'US-PA-PHL');

  const phlCatalog = await call('GET', '/v1/eligibility/programs');
  assert.equal(phlCatalog.status, 200);
  assert.deepEqual(phlCatalog.body.jurisdictions.map((j) => j.code), ['US-PA-PHL']);
  assert.ok(phlCatalog.body.programs.some((p) => p.code === 'PHL_CITY_ID'));

  // Non-admin staff cannot change instance scope
  const nonAdmin = await call('PUT', '/v1/staff/instance-scope', { jurisdictionCode: null, agencyName: null }, snapOnlyCookie);
  assert.equal(nonAdmin.status, 403);

  // Reset DB scope to unlocked for clean state
  const unlock = await call('PUT', '/v1/staff/instance-scope', { jurisdictionCode: null, agencyName: null }, adminCookie);
  assert.equal(unlock.status, 200);
  assert.equal(unlock.body.instanceScope.locked, false);
});
