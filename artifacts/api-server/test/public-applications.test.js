// Live Z3 public (no-sign-in) multi-benefit & individual-program screening,
// direct application submission, case profile handoff, PII redaction, and
// staff program-scope isolation.
import {after, before, mock, test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {handle} from '../src/partner-reporting/routes.js';
import {proofStillNeeded} from '../src/eligibility/applicant-answers.js';
import {closeZ3Pool} from '../src/eligibility/z3-engine.js';
import {
  DEFAULT_TEST_AGENCY,
  provisionAgencyAdmin,
  provisionTestAgency,
  signInAgencyAdmin,
  signInStaffForTest,
} from './agency-fixture.js';

let pg;
let rawQ;
let q;
const env = {
  PUBLIC_ORIGIN: 'https://portal.test',
  AGENCY_KEY: DEFAULT_TEST_AGENCY.agencyKey,
};
let adminCookie;
let snapOnlyCookie;

async function call(method, path, body, cookie) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  return handle(
    {method, path, body, headers, ip: '127.0.0.1', agencyKey: env.AGENCY_KEY},
    q,
    env,
  );
}

before(async () => {
  // A day the shared rules cover, whatever day the tests run.
  mock.timers.enable({apis: ['Date'], now: new Date('2027-01-01T12:00:00Z')});
  pg = new PGlite();
  rawQ = async (text, params = []) => (await pg.query(text, params)).rows;
  rawQ.tx = statements =>
    pg.transaction(async tx => {
      const out = [];
      for (const [text, params = []] of statements)
        out.push((await tx.query(text, params)).rows);
      return out;
    });
  ({agencyQuery: q} = await provisionTestAgency(rawQ));
  await provisionAgencyAdmin(rawQ, {
    agencyKey: env.AGENCY_KEY,
    username: 'director',
    displayName: 'Program Director',
    password: 'correct horse battery staple app',
  });
  adminCookie = (
    await signInAgencyAdmin(q, env, {
      agencyKey: env.AGENCY_KEY,
      username: 'director',
      password: 'correct horse battery staple app',
    })
  ).cookie;

  const cw = await call(
    'POST',
    '/v1/staff/users',
    {
      username: 'snapworker',
      displayName: 'SNAP Worker',
      email: 'snapworker@example.gov',
      role: 'caseworker',
      programs: ['snap'],
    },
    adminCookie,
  );
  assert.equal(cw.status, 201);
  snapOnlyCookie = (
    await signInStaffForTest(q, {
      agencyKey: env.AGENCY_KEY,
      username: 'snapworker',
    })
  ).cookie;
});

after(async () => {
  mock.timers.reset();
  if (pg) await pg.close();
  await closeZ3Pool();
});

async function publishBenefitPackage(definition) {
  const draft = await call(
    'POST',
    '/v1/staff/vita/rule-packages',
    {definition},
    adminCookie,
  );
  assert.equal(draft.status, 201);
  const pkgId = draft.body.package.id;
  const src = await call(
    'POST',
    `/v1/staff/vita/rule-packages/${pkgId}/sources`,
    {
      sourceUrl:
        'https://www.ecfr.gov/current/title-7/subtitle-B/chapter-II/subchapter-C/part-273',
      issuer: 'Federal Register / eCFR',
      title: `${definition.programCode} verified eligibility rule`,
      citation: `${definition.programCode} primary authority`,
      exactExcerpt: `Verified eligibility threshold for ${definition.programCode} in ${definition.jurisdictionCode}.`,
      effectiveFrom: definition.effectiveFrom,
      effectiveTo: definition.effectiveTo,
    },
    adminCookie,
  );
  assert.equal(src.status, 201);
  assert.equal(
    (
      await call(
        'POST',
        `/v1/staff/vita/rule-packages/${pkgId}/sources/${src.body.source.id}/review`,
        {
          status: 'verified',
          reason: 'Verified against primary statutory and regulatory text.',
        },
        adminCookie,
      )
    ).status,
    200,
  );
  const validated = await call(
    'POST',
    `/v1/staff/vita/rule-packages/${pkgId}/validate`,
    {},
    adminCookie,
  );
  assert.equal(validated.status, 200);
  assert.equal(validated.body.validation.allPassed, true);
  assert.equal(
    (
      await call(
        'POST',
        `/v1/staff/vita/rule-packages/${pkgId}/approve`,
        {},
        adminCookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await call(
        'POST',
        `/v1/staff/vita/rule-packages/${pkgId}/publish`,
        {},
        adminCookie,
      )
    ).status,
    200,
  );
}

test('public no-sign-in multi-benefit screening pauses unverified programs and runs live Z3 for published packages', async () => {
  // Without published rule packages, screening explicitly pauses unverified programs.
  const paused = await call('POST', '/v1/public/eligibility-screen', {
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
  assert.equal(paused.status, 200);
  assert.equal(paused.body.evaluatedCount, 4);
  assert.equal(paused.body.eligibleCount, 0);
  for (const item of paused.body.results) {
    assert.equal(item.outcome, 'manual_review_required');
    assert.equal(item.z3Verified, false);
  }

  // Publish verified SNAP rule package -> SNAP evaluates live via Z3 while unverified programs remain paused.
  await publishBenefitPackage({
    name: 'SNAP US Baseline Test Package',
    packageKey: 'benefit.snap.us',
    family: 'benefit_eligibility',
    programCode: 'SNAP',
    jurisdictionCode: 'US',
    version: '2026.1',
    effectiveFrom: '2026-10-01',
    effectiveTo: null,
    precedence: 10,
    facts: [
      {
        name: 'monthly_total_income',
        type: 'integer',
        unit: 'USD_DOLLARS',
        description: 'Monthly gross income',
      },
    ],
    outputs: [
      {
        name: 'eligible',
        type: 'boolean',
        unit: 'BOOLEAN',
        description: 'SNAP gross income eligibility',
      },
    ],
    expressions: {
      eligible: {
        op: 'lte',
        left: {op: 'fact', name: 'monthly_total_income'},
        right: {op: 'const', type: 'integer', unit: 'USD_DOLLARS', value: 2345},
      },
    },
    examples: [
      {
        name: 'Eligible household',
        facts: {monthly_total_income: 1200},
        expectedOutputs: {eligible: true},
      },
      {
        name: 'Over-income household',
        facts: {monthly_total_income: 3000},
        expectedOutputs: {eligible: false},
      },
    ],
  });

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
  assert.equal(res.body.eligibleCount, 1);
  const snap = res.body.results.find(r => r.programCode === 'SNAP');
  assert.equal(snap.outcome, 'eligible');
  assert.equal(snap.z3Verified, true);
  assert.equal(snap.rulePackageVersion, 'benefit.snap.us@2026.1');
  for (const item of res.body.results.filter(r => r.programCode !== 'SNAP')) {
    assert.equal(item.outcome, 'manual_review_required');
    assert.equal(item.z3Verified, false);
  }
});

test('public direct application persists, syncs case profile for staff ex parte review, redacts PII in audit, and isolates staff program scope', async () => {
  // Unauthenticated access to staff applications list is refused
  const unauth = await call('GET', '/v1/staff/applications');
  assert.equal(unauth.status, 401);

  // Submit a Medicaid-only single-program public application
  const medicaidRequest = {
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
  };
  // Without the attestation and a name under it, nothing is saved.
  for (const change of [
    {attestationAccepted: false},
    {attestationAccepted: undefined},
    {attestationSignedBy: ' '},
  ]) {
    const refused = await call('POST', '/v1/public/applications', {
      ...medicaidRequest,
      ...change,
    });
    assert.equal(refused.status, 422);
  }
  assert.equal((await q('select id from benefit_applications')).length, 0);
  const medicaidApp = await call(
    'POST',
    '/v1/public/applications',
    medicaidRequest,
  );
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
  const adminList = await call(
    'GET',
    '/v1/staff/applications',
    null,
    adminCookie,
  );
  assert.equal(adminList.status, 200);
  assert.equal(adminList.body.applications.length, 2);

  // SNAP-only caseworker sees only the multi-benefit application, filtered to SNAP only
  const snapList = await call(
    'GET',
    '/v1/staff/applications',
    null,
    snapOnlyCookie,
  );
  assert.equal(snapList.status, 200);
  assert.equal(snapList.body.applications.length, 1);
  assert.equal(snapList.body.applications[0].caseId, multiCaseId);
  assert.deepEqual(snapList.body.applications[0].selectedPrograms, ['SNAP']);
  assert.deepEqual(
    snapList.body.applications[0].screeningResults.map(r => r.programCode),
    ['SNAP'],
  );

  // Case eligibility profile was synced automatically — staff can run Z3 ex parte renewal with zero re-entry
  const exParte = await call(
    'POST',
    `/v1/staff/cases/${encodeURIComponent(multiCaseId)}/ex-parte-renewal`,
    {
      programCode: 'SNAP',
    },
    snapOnlyCookie,
  );
  assert.equal(exParte.status, 200);
  assert.equal(exParte.body.determination.outcome, 'additional_info_needed');
  assert.match(
    exParte.body.determination.sourcesChecked[0].source,
    /^Applicant's own answers, not verified/,
  );
  assert.deepEqual(
    exParte.body.determination.missingInformation.map(i => [i.item, i.reason]),
    [['applicant_answers', 'unverified']],
  );
  assert.match(
    exParte.body.determination.missingInformation[0].detail,
    /7 CFR 273\.2\(f\)\(1\), \(f\)\(8\)/,
  );

  // Staff check the answers and save them unchanged, and the same renewal goes through.
  const profilePath = `/v1/staff/cases/${encodeURIComponent(multiCaseId)}/eligibility-profile`;
  const before = await call('GET', profilePath, null, snapOnlyCookie);
  assert.equal(before.body.profile.selfReported, true);
  const confirmed = await call('PUT', profilePath, {}, snapOnlyCookie);
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.profile.selfReported, false);
  assert.equal(confirmed.body.profile.monthlyEarnedIncome, 1200);
  const after = await call('GET', profilePath, null, snapOnlyCookie);
  assert.equal(after.body.versions.length, 1);
  assert.equal(after.body.versions[0].status, 'active');
  assert.equal(after.body.versions[0].recordedBy, 'applicant:public');
  assert.match(after.body.versions[0].reviewedBy, /^staff:/);
  assert.equal(
    (
      await q(
        "select id from audit_log where action = 'APPLICANT_ANSWERS_CONFIRMED'",
      )
    ).length,
    1,
  );
  // Saving it again changes nothing.
  await call('PUT', profilePath, {}, snapOnlyCookie);
  assert.equal(
    (
      await q(
        "select id from audit_log where action = 'APPLICANT_ANSWERS_CONFIRMED'",
      )
    ).length,
    1,
  );

  const renewed = await call(
    'POST',
    `/v1/staff/cases/${encodeURIComponent(multiCaseId)}/ex-parte-renewal`,
    {programCode: 'SNAP'},
    snapOnlyCookie,
  );
  assert.equal(renewed.body.determination.outcome, 'eligible');
  assert.deepEqual(renewed.body.determination.missingInformation, []);
  assert.equal(renewed.body.determination.z3Proof.proofVerified, true);
  // $1,200 less 20% and the $217 standard deduction: the profile staff see is the one the applicant sent.
  assert.equal(renewed.body.determination.z3Proof.model.net_income, 743);

  // Audit log must not contain applicant name or contact value
  const auditRows = await q(
    "select detail::text as detail from audit_log where action = 'PUBLIC_APPLICATION_SUBMITTED'",
  );
  assert.equal(auditRows.length, 2);
  for (const row of auditRows) {
    assert.ok(!row.detail.includes('Jordan Example'));
    assert.ok(!row.detail.includes('jordan@example.invalid'));
    assert.ok(!row.detail.includes('Taylor Applicant'));
    assert.ok(!row.detail.includes('215-555-0199'));
  }
});

test('a SNAP application due in 7 days is flagged to the applicant and to SNAP staff only', async () => {
  const apply = async (selectedPrograms, profile) => {
    const res = await call('POST', '/v1/public/applications', {
      applicationKind:
        selectedPrograms.length === 1 ? 'single_program' : 'multi_benefit',
      selectedPrograms,
      profile: {
        jurisdictionCode: 'US-PA',
        householdSize: 1,
        applicantAge: 40,
        ...profile,
      },
      applicantName: 'Casey Example',
      preferredContactMethod: 'none',
      attestationAccepted: true,
      attestationSignedBy: 'Casey Example',
    });
    assert.equal(res.status, 201);
    return res.body.application;
  };
  const flagOf = application =>
    application.screeningResults.find(r => r.expeditedService)
      ?.expeditedService;
  const expected = {days: 7, authority: '7 CFR 273.2(i)'};

  const urgent = await apply(['MEDICAID', 'SNAP'], {
    monthlyEarnedIncome: 100,
    countableResources: 50,
  });
  assert.deepEqual(flagOf(urgent), expected);
  assert.equal(
    urgent.screeningResults.find(r => r.expeditedService).programCode,
    'SNAP',
  );
  const ordinary = await apply(['SNAP'], {monthlyEarnedIncome: 900});
  assert.equal(flagOf(ordinary), undefined);
  const medicaidOnly = await apply(['MEDICAID'], {monthlyEarnedIncome: 0});
  assert.equal(flagOf(medicaidOnly), undefined);

  // The two questions: a farmworker with no other pay, and rent plus the $887 Pennsylvania heating allowance.
  const farmworker = await apply(['SNAP'], {
    monthlyEarnedIncome: 900,
    farmWork: 'pay_ended_or_not_started',
  });
  assert.deepEqual(flagOf(farmworker), expected);
  const heating = await apply(['SNAP'], {
    monthlyEarnedIncome: 900,
    shelterCosts: 200,
    utilityCosts: 150,
    utilityBills: ['heating'],
    farmWork: 'no',
  });
  assert.deepEqual(flagOf(heating), expected);

  const saved = await q(
    `select case_id, expedited_snap_eligible as flag
     from benefit_applications where case_id = any($1)`,
    [
      [
        urgent.caseId,
        ordinary.caseId,
        medicaidOnly.caseId,
        farmworker.caseId,
        heating.caseId,
      ],
    ],
  );
  assert.deepEqual(
    Object.fromEntries(saved.map(row => [row.case_id, row.flag])),
    {
      [urgent.caseId]: true,
      [ordinary.caseId]: false,
      [medicaidOnly.caseId]: false,
      [farmworker.caseId]: true,
      [heating.caseId]: true,
    },
  );

  const listFor = async cookie =>
    (await call('GET', '/v1/staff/applications', null, cookie)).body
      .applications;
  for (const cookie of [adminCookie, snapOnlyCookie]) {
    const list = await listFor(cookie);
    // Applications that are not due in 7 days came in after the first one, and it still comes before them.
    assert.deepEqual(
      list.slice(0, 3).map(a => a.caseId),
      [heating.caseId, farmworker.caseId, urgent.caseId],
    );
    assert.deepEqual(flagOf(list[2]), expected);
    const other = list.find(a => a.caseId === ordinary.caseId);
    assert.equal(flagOf(other), undefined);
    // It left both questions blank.
    assert.deepEqual(other.screeningResults[0].expeditedServiceCheck, [
      'farm_work',
    ]);
  }

  // Staff who do not handle SNAP see the Medicaid part, without the flag or its place at the top.
  const medicaidWorker = await call(
    'POST',
    '/v1/staff/users',
    {
      username: 'medicaidworker',
      displayName: 'Medicaid Worker',
      email: 'medicaidworker@example.gov',
      role: 'caseworker',
      programs: ['medicaid'],
    },
    adminCookie,
  );
  assert.equal(medicaidWorker.status, 201);
  const {cookie} = await signInStaffForTest(q, {
    agencyKey: env.AGENCY_KEY,
    username: 'medicaidworker',
  });
  const list = await listFor(cookie);
  assert.equal(list[0].caseId, medicaidOnly.caseId);
  const seen = list.find(a => a.caseId === urgent.caseId);
  assert.deepEqual(seen.selectedPrograms, ['MEDICAID']);
  assert.equal(flagOf(seen), undefined);
});

test('white-label agency jurisdiction lock isolates catalog, screening, applications, and staff endpoints', async () => {
  const {agencyQuery: mdQuery} = await provisionTestAgency(rawQ, {
    agencyKey: 'maryland-dhs',
    displayName: 'Maryland DHS',
    hostname: 'md.example.test',
    jurisdictionCode: 'US-MD',
    seedDemo: false,
  });
  await provisionAgencyAdmin(rawQ, {
    agencyKey: 'maryland-dhs',
    username: 'mddirector',
    displayName: 'Maryland Director',
    password: 'correct horse battery staple md',
  });
  const mdAdmin = await signInAgencyAdmin(mdQuery, env, {
    agencyKey: 'maryland-dhs',
    username: 'mddirector',
    password: 'correct horse battery staple md',
  });
  const callMd = (method, path, body, cookie) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    return handle(
      {method, path, body, headers, ip: '127.0.0.1', agencyKey: 'maryland-dhs'},
      mdQuery,
      {...env, AGENCY_KEY: 'maryland-dhs'},
    );
  };

  // Catalog on a Maryland agency only exposes US-MD and excludes Philadelphia/California programs
  const catalog = await callMd('GET', '/v1/eligibility/programs');
  assert.equal(catalog.status, 200);
  assert.equal(catalog.body.instanceScope.locked, true);
  assert.equal(catalog.body.instanceScope.jurisdictionCode, 'US-MD');
  assert.equal(catalog.body.instanceScope.agencyName, 'Maryland DHS');
  assert.deepEqual(
    catalog.body.jurisdictions.map(j => j.code),
    ['US-MD'],
  );
  assert.ok(!catalog.body.programs.some(p => p.code === 'PHL_CITY_ID'));
  assert.ok(!catalog.body.programs.some(p => p.code === 'PHL_HOMESTEAD'));
  assert.ok(catalog.body.programs.some(p => p.code === 'MEDICAID'));

  // Screening for another jurisdiction (US-PA-PHL) on a Maryland agency is refused with 422
  const wrongJurisdiction = await callMd(
    'POST',
    '/v1/public/eligibility-screen',
    {
      profile: {
        jurisdictionCode: 'US-PA-PHL',
        householdSize: 1,
        applicantAge: 30,
        monthlyEarnedIncome: 1000,
        monthlyUnearnedIncome: 0,
        countableResources: 0,
      },
    },
  );
  assert.equal(wrongJurisdiction.status, 422);

  // Applying for a Philadelphia-only program on a Maryland agency is refused with 422
  const wrongProgram = await callMd('POST', '/v1/public/applications', {
    applicationKind: 'single_program',
    selectedPrograms: ['PHL_CITY_ID'],
    profile: {
      jurisdictionCode: 'US-MD',
      householdSize: 1,
      applicantAge: 30,
      monthlyEarnedIncome: 1000,
      monthlyUnearnedIncome: 0,
      countableResources: 0,
    },
    applicantName: 'Morgan Maryland',
    preferredContactMethod: 'email',
    contactValue: 'morgan@example.invalid',
    attestationAccepted: true,
    attestationSignedBy: 'Morgan Maryland',
  });
  assert.equal(wrongProgram.status, 422);

  // Agency admins and caseworkers cannot self-modify platform-managed agency scope
  const agencyScopeUpdate = await callMd(
    'PUT',
    '/v1/staff/instance-scope',
    {
      jurisdictionCode: null,
      agencyName: null,
    },
    mdAdmin.cookie,
  );
  assert.equal(agencyScopeUpdate.status, 403);

  const nonAdmin = await call(
    'PUT',
    '/v1/staff/instance-scope',
    {jurisdictionCode: null, agencyName: null},
    snapOnlyCookie,
  );
  assert.equal(nonAdmin.status, 403);
});

test("each program asks for proof of an applicant's answers only where its own rules do", async () => {
  const programs = [
    'SNAP',
    'MEDICAID',
    'WIC',
    'SSI',
    'LIFELINE',
    'CHIP',
    'NSLP',
    'SEBT',
    'LIHEAP',
  ];
  const submitted = await call('POST', '/v1/public/applications', {
    applicationKind: 'multi_benefit',
    selectedPrograms: programs,
    profile: {
      jurisdictionCode: 'US-VA',
      householdSize: 3,
      applicantAge: 34,
      monthlyEarnedIncome: 1500,
      monthlyUnearnedIncome: 0,
      countableResources: 500,
      hasMinorChild: true,
    },
    applicantName: 'Robin Applicant',
    preferredContactMethod: 'none',
    attestationAccepted: true,
    attestationSignedBy: 'Robin Applicant',
  });
  assert.equal(submitted.status, 201);
  const casePath = `/v1/staff/cases/${encodeURIComponent(submitted.body.application.caseId)}`;
  const renew = async programCode =>
    (
      await call(
        'POST',
        `${casePath}/ex-parte-renewal`,
        {programCode},
        adminCookie,
      )
    ).body.determination;
  const asksForProof = determination =>
    determination.missingInformation.some(i => i.item === 'applicant_answers');

  for (const code of ['SNAP', 'MEDICAID', 'WIC', 'SSI', 'LIFELINE']) {
    const determination = await renew(code);
    assert.ok(asksForProof(determination), code);
    assert.ok(
      !['eligible', 'ex_parte_renewed', 'excluded'].includes(
        determination.outcome,
      ),
      `${code}: ${determination.outcome}`,
    );
  }
  for (const code of ['CHIP', 'NSLP', 'SEBT', 'LIHEAP'])
    assert.ok(!asksForProof(await renew(code)), code);
  assert.equal((await renew('NSLP')).outcome, 'eligible');

  // An income record from an earlier renewal, or for a month still to come, is not a check of today's answers. A current
  // one is, for Medicaid. This applicant is an expansion adult, renewed every 6 months from January 2027.
  const addIncome = month =>
    call(
      'POST',
      `${casePath}/agency-records`,
      {
        month,
        program: 'medicaid',
        kind: 'income',
        monthlyIncome: 1500,
        source: 'Quarterly wage records',
      },
      adminCookie,
    );
  assert.equal((await addIncome('2026-06')).status, 201);
  assert.equal((await addIncome('2027-02')).status, 201);
  assert.ok(asksForProof(await renew('MEDICAID')));
  assert.equal((await addIncome('2026-07')).status, 201);
  const medicaid = await renew('MEDICAID');
  assert.ok(!asksForProof(medicaid));
  assert.equal(medicaid.outcome, 'ex_parte_renewed');
  // The Medicaid record says nothing for SNAP, which still needs its own proof.
  assert.ok(asksForProof(await renew('SNAP')));
});

test('how old an income record can be follows how often Medicaid renews that person', () => {
  const accepted = (profile, recordMonth, effectiveDate) =>
    proofStillNeeded({
      programCode: 'MEDICAID',
      profile: {
        selfReported: true,
        applicantAge: 30,
        medicaidCategory: 'adult_expansion',
        ...profile,
      },
      agencyMonthlyRows: [{kind: 'income', month: recordMonth}],
      effectiveDate,
    }) === null;
  // 42 U.S.C. 1396a(e)(14)(L): every 6 months for expansion adults from January 2027, and every 12 before.
  assert.ok(accepted({}, '2026-07', '2027-01-01'));
  assert.ok(!accepted({}, '2026-06', '2027-01-01'));
  assert.ok(accepted({}, '2025-12', '2026-12-31'));
  // Everyone else stays at 12 months.
  for (const profile of [
    {medicaidCategory: 'parent_caretaker'},
    {isPregnant: true},
    {applicantAge: 12},
  ]) {
    assert.ok(accepted(profile, '2026-01', '2027-01-01'));
    assert.ok(!accepted(profile, '2025-12', '2027-01-01'));
  }
});
