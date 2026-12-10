// Live Z3 unified rule-package engine, paused unverified defaults, agency-first source ordering,
// program-access isolation, VITA tax workflows (IRS certification gate, published Z3 rule proof,
// separation of duties, consent, FTI redaction), and audit-log integrity.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { handle } from '../src/partner-reporting/routes.js';
import { resetDemo } from '../src/partner-reporting/store.js';
import { checkAuditLog } from '../src/partner-reporting/audit-log.js';
import { PROGRAM_CATALOG } from '../src/eligibility/program-catalog.js';

let pg;
let q;
const env = { OWNER_SETUP_CODE: crypto.randomBytes(24).toString('hex'), PUBLIC_ORIGIN: 'https://portal.test' };
let adminCookie;
let snapOnlyCookie;
let reviewerCookie;

async function call(method, path, body, cookie) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  return handle({ method, path, body, headers, ip: '127.0.0.1' }, q, env);
}

async function publishRulePackage(definition, source) {
  const draft = await call('POST', '/v1/staff/vita/rule-packages', { definition }, adminCookie);
  assert.equal(draft.status, 201);
  const pkgId = draft.body.package.id;
  const src = await call('POST', `/v1/staff/vita/rule-packages/${pkgId}/sources`, source, adminCookie);
  assert.equal(src.status, 201);
  assert.equal((await call('POST', `/v1/staff/vita/rule-packages/${pkgId}/sources/${src.body.source.id}/review`, {
    status: 'verified',
    reason: 'Verified against official primary statutory and regulatory text.',
  }, adminCookie)).status, 200);
  const validated = await call('POST', `/v1/staff/vita/rule-packages/${pkgId}/validate`, {}, adminCookie);
  assert.equal(validated.status, 200);
  assert.equal(validated.body.validation.allPassed, true);
  assert.equal((await call('POST', `/v1/staff/vita/rule-packages/${pkgId}/approve`, {}, adminCookie)).status, 200);
  assert.equal((await call('POST', `/v1/staff/vita/rule-packages/${pkgId}/publish`, {}, adminCookie)).status, 200);
  return pkgId;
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
    password: 'correct horse battery staple z3',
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
  const cwSignIn = await call('POST', '/v1/staff/sign-in', {
    username: 'snapworker',
    password: cw.body.temporaryPassword,
  });
  snapOnlyCookie = cwSignIn.headers['Set-Cookie'].split(';')[0];
  const cwPwd = await call('POST', '/v1/staff/password', {
    currentPassword: cw.body.temporaryPassword,
    newPassword: 'amber cedar harbor lantern quartz',
  }, snapOnlyCookie);
  assert.equal(cwPwd.status, 200);

  const rev = await call('POST', '/v1/staff/users', {
    username: 'vitareviewer',
    displayName: 'VITA Quality Reviewer',
    role: 'vita_quality_reviewer',
    programs: ['vita'],
  }, adminCookie);
  assert.equal(rev.status, 201);
  const revSignIn = await call('POST', '/v1/staff/sign-in', {
    username: 'vitareviewer',
    password: rev.body.temporaryPassword,
  });
  reviewerCookie = revSignIn.headers['Set-Cookie'].split(';')[0];
  const revPwd = await call('POST', '/v1/staff/password', {
    currentPassword: rev.body.temporaryPassword,
    newPassword: 'velvet orchid compass meadow flint',
  }, reviewerCookie);
  assert.equal(revPwd.status, 200);
});

after(async () => {
  await pg.close();
});

test('public eligibility catalog exposes all 41 jawn_iee program codes, jurisdiction units, and admin exclusions', async () => {
  const res = await call('GET', '/v1/eligibility/programs');
  assert.equal(res.status, 200);
  assert.equal(res.body.programCount, 41);
  assert.equal(res.body.programs.length, 41);
  assert.equal(PROGRAM_CATALOG.length, 41);
  const codes = new Set(res.body.programs.map((p) => p.code));
  for (const required of ['MEDICAID', 'SNAP', 'VITA', 'EITC', 'CTC', 'CA_CALEITC', 'PHL_BSRP', 'PHL_CITY_ID', 'PHL_HOMESTEAD', 'PHL_BIRT_EXEMPT', 'PA_PACE', 'SSI']) {
    assert.ok(codes.has(required), `missing program code ${required}`);
  }
  const unitTypes = new Set(res.body.jurisdictions.map((j) => j.unitType));
  assert.ok(unitTypes.has('municipality'));
  assert.ok(unitTypes.has('district'));
});

test('unverified programs pause for manual review until a verified Z3 rule package is published', async () => {
  await call('PUT', '/v1/staff/cases/C-1001/eligibility-profile', {
    jurisdictionCode: 'US-MD',
    pathway: 'magi',
    medicaidCategory: 'adult_expansion',
    householdSize: 1,
    applicantAge: 34,
    monthlyEarnedIncome: 1850,
    monthlyUnearnedIncome: 0,
  }, adminCookie);

  const paused = await call('POST', '/v1/staff/cases/C-1001/ex-parte-renewal', { programCode: 'MEDICAID' }, adminCookie);
  assert.equal(paused.status, 200);
  assert.equal(paused.body.determination.outcome, 'manual_review_required');
  assert.equal(paused.body.determination.z3Proof, null);

  // Publish a verified US-MD MAGI Medicaid rule package through the governance API.
  const OUTCOMES = ['ex_parte_renewed', 'excluded', 'ineligible', 'additional_info_needed'];
  await publishRulePackage({
    name: 'US-MD MAGI Medicaid Ex Parte Package',
    packageKey: 'benefit.medicaid.us_md.magi',
    family: 'benefit_eligibility',
    programCode: 'MEDICAID',
    jurisdictionCode: 'US-MD',
    version: '2026.1',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    precedence: 10,
    facts: [
      { name: 'monthly_total_income', type: 'integer', unit: 'USD_DOLLARS', description: 'Monthly MAGI income' },
      { name: 'admin_excluded', type: 'boolean', unit: 'BOOLEAN', description: 'Agency-held administrative exclusion present' },
      { name: 'agency_facts_verified', type: 'boolean', unit: 'BOOLEAN', description: 'All agency facts verified' },
      { name: 'conflicting_or_stale', type: 'boolean', unit: 'BOOLEAN', description: 'Conflicting or stale agency fact present' },
    ],
    outputs: [
      { name: 'outcome', type: 'enum', unit: 'ENUM', values: OUTCOMES, description: 'Ex parte renewal outcome' },
    ],
    expressions: {
      outcome: {
        op: 'if',
        condition: {
          op: 'or',
          values: [
            { op: 'fact', name: 'conflicting_or_stale' },
            { op: 'not', value: { op: 'fact', name: 'agency_facts_verified' } },
          ],
        },
        then: { op: 'const', type: 'enum', unit: 'ENUM', values: OUTCOMES, value: 'additional_info_needed' },
        else: {
          op: 'if',
          condition: { op: 'lte', left: { op: 'fact', name: 'monthly_total_income' }, right: { op: 'const', type: 'integer', unit: 'USD_DOLLARS', value: 1901 } },
          then: {
            op: 'if',
            condition: { op: 'fact', name: 'admin_excluded' },
            then: { op: 'const', type: 'enum', unit: 'ENUM', values: OUTCOMES, value: 'excluded' },
            else: { op: 'const', type: 'enum', unit: 'ENUM', values: OUTCOMES, value: 'ex_parte_renewed' },
          },
          else: { op: 'const', type: 'enum', unit: 'ENUM', values: OUTCOMES, value: 'ineligible' },
        },
      },
    },
    examples: [
      {
        name: 'Eligible adult under 143% FPL',
        facts: { monthly_total_income: 1850, admin_excluded: false, agency_facts_verified: true, conflicting_or_stale: false },
        expectedOutputs: { outcome: 'ex_parte_renewed' },
      },
      {
        name: 'Admin-excluded adult',
        facts: { monthly_total_income: 1100, admin_excluded: true, agency_facts_verified: true, conflicting_or_stale: false },
        expectedOutputs: { outcome: 'excluded' },
      },
      {
        name: 'Over-income adult',
        facts: { monthly_total_income: 1950, admin_excluded: false, agency_facts_verified: true, conflicting_or_stale: false },
        expectedOutputs: { outcome: 'ineligible' },
      },
      {
        name: 'Conflicting agency fact stops for focused request',
        facts: { monthly_total_income: 1100, admin_excluded: true, agency_facts_verified: false, conflicting_or_stale: true },
        expectedOutputs: { outcome: 'additional_info_needed' },
      },
    ],
  }, {
    sourceUrl: 'https://www.ecfr.gov/current/title-42/chapter-IV/subchapter-C/part-435/subpart-G/section-435.603',
    issuer: 'CMS / HHS',
    title: '42 CFR 435.603 and 2026 HHS Poverty Guidelines',
    citation: '42 CFR 435.603(d)(4); 42 CFR 435.916',
    exactExcerpt: 'Apply a 5 percentage point FPL disregard to the applicable MAGI income standard.',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
  });

  // Now live Z3 determination succeeds with agency-first source ordering and proof!
  const run = await call('POST', '/v1/staff/cases/C-1001/ex-parte-renewal', { programCode: 'MEDICAID' }, adminCookie);
  assert.equal(run.status, 200);
  const det = run.body.determination;
  assert.equal(det.outcome, 'ex_parte_renewed');
  assert.equal(det.rulePackageVersion, 'benefit.medicaid.us_md.magi@2026.1');
  assert.equal(det.z3Proof.proofVerified, true);
  assert.equal(det.z3Proof.uniqueness, 'unsat');
  assert.match(det.z3Proof.solverVersion, /^5\./);
  assert.equal(det.sourcesChecked[0].order, 1);
  assert.match(det.sourcesChecked[0].source, /Agency eligibility profile/);
  assert.equal(det.sourcesChecked[2].order, 3);
  assert.match(det.sourcesChecked[2].source, /Approved community partner/);

  // Above limit -> ineligible.
  await call('PUT', '/v1/staff/cases/C-1001/eligibility-profile', { monthlyEarnedIncome: 1950 }, adminCookie);
  const over = await call('POST', '/v1/staff/cases/C-1001/ex-parte-renewal', { programCode: 'MEDICAID' }, adminCookie);
  assert.equal(over.status, 200);
  assert.equal(over.body.determination.outcome, 'ineligible');
  assert.equal(over.body.determination.z3Proof.proofVerified, true);

  // Admin exclusion + conflicting fact stop.
  await call('PUT', '/v1/staff/cases/C-EX-1/eligibility-profile', {
    jurisdictionCode: 'US-MD', pathway: 'magi', medicaidCategory: 'adult_expansion',
    householdSize: 1, applicantAge: 40, monthlyEarnedIncome: 1100,
  }, adminCookie);
  await call('POST', '/v1/staff/cases/C-EX-1/agency-facts', {
    factKind: 'admin_exclusion', factCode: 'mandatory_eligibility_group',
    sourceName: 'State MMIS Eligibility Master', verificationStatus: 'verified',
  }, adminCookie);
  const excluded = await call('POST', '/v1/staff/cases/C-EX-1/ex-parte-renewal', { programCode: 'MEDICAID' }, adminCookie);
  assert.equal(excluded.body.determination.outcome, 'excluded');

  await call('POST', '/v1/staff/cases/C-EX-1/agency-facts', {
    factKind: 'income_verification', factCode: 'swica_wage_mismatch',
    sourceName: 'State Wage Records (SWICA)', verificationStatus: 'conflicting',
  }, adminCookie);
  const conflict = await call('POST', '/v1/staff/cases/C-EX-1/ex-parte-renewal', { programCode: 'MEDICAID' }, adminCookie);
  assert.equal(conflict.body.determination.outcome, 'additional_info_needed');
  assert.ok(conflict.body.determination.missingInformation.length >= 1);
});

test('program-access isolation blocks SNAP-only staff from Medicaid renewals, Medicaid determinations, and VITA', async () => {
  const medRefused = await call('POST', '/v1/staff/cases/C-1001/ex-parte-renewal', { programCode: 'MEDICAID' }, snapOnlyCookie);
  assert.equal(medRefused.status, 403);

  const vitaRefused = await call('GET', '/v1/staff/vita/returns', null, snapOnlyCookie);
  assert.equal(vitaRefused.status, 403);

  const dets = await call('GET', '/v1/staff/cases/C-1001/determinations', null, snapOnlyCookie);
  assert.equal(dets.status, 200);
  assert.equal(dets.body.determinations.filter((d) => d.programCode === 'MEDICAID').length, 0);

  const record = await call('GET', '/v1/staff/cases/C-1001/months/2027-03/record', null, adminCookie);
  assert.equal(record.status, 200);
  assert.ok(record.body.eligibilityProfile);
  assert.ok(Array.isArray(record.body.exParteDeterminations));
  assert.ok(record.body.exParteDeterminations.length >= 1);
});

test('VITA tax workflow enforces IRS Link & Learn cert gate, published Z3 tax proof, separation of duties, consent, and FTI redaction', async () => {
  // Without IRS Link & Learn certification -> refused 403.
  const blocked = await call('POST', '/v1/staff/vita/returns', {
    caseId: 'C-1001',
    jurisdictionCode: 'US-MD',
    taxYear: 2026,
    filingStatus: 'head_of_household',
    returnData: { wages: 24000, federalWithholding: 1800, qualifyingChildren: 1, marylandCounty: 'baltimore_city' },
  }, adminCookie);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'IRS_CERT_REQUIRED');

  // Record Advanced certs for director (preparer) and vitareviewer.
  assert.equal((await call('POST', '/v1/staff/vita/certifications', {
    username: 'director', certificationTier: 'advanced', expiresOn: '2027-04-15',
  }, adminCookie)).status, 201);
  assert.equal((await call('POST', '/v1/staff/vita/certifications', {
    username: 'vitareviewer', certificationTier: 'advanced', expiresOn: '2027-04-15',
  }, adminCookie)).status, 201);

  // Create return (tagged tax_7yr).
  const created = await call('POST', '/v1/staff/vita/returns', {
    caseId: 'C-1001',
    jurisdictionCode: 'US-MD',
    taxYear: 2026,
    filingStatus: 'head_of_household',
    returnData: { wages: 24000, federalWithholding: 1800, qualifyingChildren: 1, marylandCounty: 'baltimore_city' },
  }, adminCookie);
  assert.equal(created.status, 201);
  assert.equal(created.body.taxReturn.retentionTag, 'tax_7yr');
  const returnId = created.body.taxReturn.id;

  // Before a verified VITA rule package is published, calculation pauses with 409.
  const pausedCalc = await call('POST', `/v1/staff/vita/returns/${returnId}/calculate`, {}, adminCookie);
  assert.equal(pausedCalc.status, 409);
  assert.equal(pausedCalc.body.code, 'RULE_PACKAGE_UNAVAILABLE');

  // Publish verified TY2026 US-MD VITA rule package.
  const vitaPkgId = await publishRulePackage({
    name: 'US-MD TY2026 VITA Federal and Maryland EITC Package',
    packageKey: 'vita.us_md.ty2026',
    family: 'tax_calculation',
    programCode: 'VITA',
    jurisdictionCode: 'US-MD',
    version: '2026.1',
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-12-31',
    precedence: 10,
    facts: [
      { name: 'tax_year', type: 'integer', unit: 'YEAR', description: 'Tax year' },
      { name: 'wages_cents', type: 'integer', unit: 'USD_CENTS', description: 'W-2 wages in cents' },
      { name: 'federal_withholding_cents', type: 'integer', unit: 'USD_CENTS', description: 'Federal withholding in cents' },
      { name: 'qualifying_children', type: 'integer', unit: 'COUNT', description: 'Qualifying children' },
    ],
    outputs: [
      { name: 'eitc_eligible', type: 'boolean', unit: 'BOOLEAN', description: 'Federal EITC eligibility' },
      { name: 'eitc_cents', type: 'integer', unit: 'USD_CENTS', description: 'Federal EITC in cents' },
      { name: 'maryland_eitc_cents', type: 'integer', unit: 'USD_CENTS', description: 'Maryland EITC in cents' },
      { name: 'federal_refund_cents', type: 'integer', unit: 'USD_CENTS', description: 'Federal refund in cents' },
    ],
    expressions: {
      eitc_eligible: {
        op: 'and',
        values: [
          { op: 'gt', left: { op: 'fact', name: 'wages_cents' }, right: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 0 } },
          { op: 'lte', left: { op: 'fact', name: 'wages_cents' }, right: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 5043400 } },
          { op: 'gte', left: { op: 'fact', name: 'qualifying_children' }, right: { op: 'const', type: 'integer', unit: 'COUNT', value: 1 } },
        ],
      },
      eitc_cents: {
        op: 'if',
        condition: {
          op: 'and',
          values: [
            { op: 'gt', left: { op: 'fact', name: 'wages_cents' }, right: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 0 } },
            { op: 'lte', left: { op: 'fact', name: 'wages_cents' }, right: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 5043400 } },
            { op: 'gte', left: { op: 'fact', name: 'qualifying_children' }, right: { op: 'const', type: 'integer', unit: 'COUNT', value: 1 } },
          ],
        },
        then: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 422400 },
        else: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 0 },
      },
      maryland_eitc_cents: {
        op: 'scale',
        value: {
          op: 'if',
          condition: {
            op: 'and',
            values: [
              { op: 'gt', left: { op: 'fact', name: 'wages_cents' }, right: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 0 } },
              { op: 'lte', left: { op: 'fact', name: 'wages_cents' }, right: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 5043400 } },
              { op: 'gte', left: { op: 'fact', name: 'qualifying_children' }, right: { op: 'const', type: 'integer', unit: 'COUNT', value: 1 } },
            ],
          },
          then: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 422400 },
          else: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 0 },
        },
        numerator: 45,
        denominator: 100,
      },
      federal_refund_cents: {
        op: 'add',
        left: { op: 'fact', name: 'federal_withholding_cents' },
        right: {
          op: 'if',
          condition: {
            op: 'and',
            values: [
              { op: 'gt', left: { op: 'fact', name: 'wages_cents' }, right: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 0 } },
              { op: 'lte', left: { op: 'fact', name: 'wages_cents' }, right: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 5043400 } },
              { op: 'gte', left: { op: 'fact', name: 'qualifying_children' }, right: { op: 'const', type: 'integer', unit: 'COUNT', value: 1 } },
            ],
          },
          then: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 422400 },
          else: { op: 'const', type: 'integer', unit: 'USD_CENTS', value: 0 },
        },
      },
    },
    examples: [
      {
        name: 'Eligible Maryland HOH return',
        facts: { tax_year: 2026, wages_cents: 2400000, federal_withholding_cents: 180000, qualifying_children: 1 },
        expectedOutputs: { eitc_eligible: true, eitc_cents: 422400, maryland_eitc_cents: 190080, federal_refund_cents: 602400 },
      },
    ],
  }, {
    sourceUrl: 'https://www.irs.gov/pub/irs-drop/rp-25-32.pdf',
    issuer: 'Internal Revenue Service & Comptroller of Maryland',
    title: 'Rev. Proc. 2025-32 & Md. Code Tax-Gen. 10-704',
    citation: '26 U.S.C. 32; Rev. Proc. 2025-32; Md. Code, Tax-Gen. 10-704',
    exactExcerpt: 'Federal EITC and Maryland refundable EITC at 45 percent of the federal credit.',
    effectiveFrom: '2026-01-01',
    effectiveTo: '2026-12-31',
  });

  // Calculate via published Z3 package.
  const calc = await call('POST', `/v1/staff/vita/returns/${returnId}/calculate`, {}, adminCookie);
  assert.equal(calc.status, 200);
  assert.equal(calc.body.taxReturn.status, 'calculated');
  assert.equal(calc.body.taxReturn.rulePackageId, vitaPkgId);
  assert.equal(calc.body.taxReturn.calculation.outputs.eitc_cents, 422400);
  assert.equal(calc.body.taxReturn.calculation.outputs.maryland_eitc_cents, 190080);
  assert.equal(calc.body.taxReturn.z3CreditVerification.proofVerified, true);
  assert.equal(calc.body.taxReturn.z3CreditVerification.eligibleByZ3, true);

  // Separation of duties: preparer (director) cannot quality-review their own return.
  const selfReview = await call('POST', `/v1/staff/vita/returns/${returnId}/quality-review`, { notes: 'self check' }, adminCookie);
  assert.equal(selfReview.status, 422);
  assert.equal(selfReview.body.code, 'SEPARATION_OF_DUTIES_VIOLATION');

  // Cannot queue for e-file before independent quality review.
  const earlyQueue = await call('POST', `/v1/staff/vita/returns/${returnId}/queue-efile`, {
    consentAccepted: true, signerName: 'Jane Taxpayer',
  }, adminCookie);
  assert.equal(earlyQueue.status, 409);
  assert.equal(earlyQueue.body.code, 'QUALITY_REVIEW_REQUIRED');

  // Independent reviewer approves quality review.
  const qr = await call('POST', `/v1/staff/vita/returns/${returnId}/quality-review`, { notes: 'Verified W-2 and EITC' }, reviewerCookie);
  assert.equal(qr.status, 200);
  assert.equal(qr.body.taxReturn.status, 'quality_reviewed');
  assert.equal(qr.body.taxReturn.reviewedBy, 'vitareviewer');

  // Queue for e-file with taxpayer consent + signature hash.
  const queued = await call('POST', `/v1/staff/vita/returns/${returnId}/queue-efile`, {
    consentAccepted: true, signerName: 'Jane Taxpayer',
  }, adminCookie);
  assert.equal(queued.status, 200);
  assert.equal(queued.body.taxReturn.status, 'queued_efile');
  assert.equal(queued.body.taxReturn.taxpayerSignatureHash.length, 64);

  // Hash-chained audit log integrity check passes and contains no raw wages/FTI values.
  const auditCheck = await checkAuditLog(q);
  assert.equal(auditCheck.changedEntryIds.length, 0);
  const rawAudit = await q('select action, detail from audit_log');
  assert.ok(rawAudit.some((r) => r.action === 'VITA_SOD_VIOLATION_DENIED'));
  assert.ok(rawAudit.some((r) => r.action === 'EX_PARTE_DETERMINATION_RUN'));
  for (const entry of rawAudit) {
    assert.doesNotMatch(JSON.stringify(entry.detail), /24000/);
  }
});
