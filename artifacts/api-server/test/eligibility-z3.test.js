// Live Z3 neurosymbolic eligibility engine, MAGI/Non-MAGI boundaries, SNAP benefit verification,
// 41-program catalog, agency-first source ordering, program-access isolation, VITA tax workflows
// (IRS certification gate, separation of duties, FTI redaction), and audit-log integrity.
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

  // Create a SNAP-only caseworker to test program-access isolation.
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

  // Create a second VITA-capable staff member for independent quality review.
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
  // All 41 programs now have formal rule packages (none left in manual_review_required).
  assert.equal(
    res.body.programs.filter((p) => p.ruleEngine === 'manual_review_required').length,
    0,
  );
  const byCode = new Map(res.body.programs.map((p) => [p.code, p]));
  assert.equal(byCode.get('PHL_CITY_ID')?.ruleEngine, 'z3_phl_city_id');
  assert.equal(byCode.get('PHL_HOMESTEAD')?.ruleEngine, 'z3_phl_homestead');
  assert.equal(byCode.get('PHL_BIRT_EXEMPT')?.ruleEngine, 'z3_phl_birt_exempt');
  const codes = new Set(res.body.programs.map((p) => p.code));
  for (const required of ['MEDICAID', 'SNAP', 'VITA', 'EITC', 'CTC', 'CA_CALEITC', 'PHL_BSRP', 'PHL_CITY_ID', 'PHL_HOMESTEAD', 'PHL_BIRT_EXEMPT', 'PA_PACE', 'SSI']) {
    assert.ok(codes.has(required), `missing program code ${required}`);
  }
  // Jurisdictions include municipal and district units, not only states.
  const unitTypes = new Set(res.body.jurisdictions.map((j) => j.unitType));
  assert.ok(unitTypes.has('municipality'));
  assert.ok(unitTypes.has('district'));
});

test('live Z3 MAGI Medicaid ex parte renewal applies 5% FPL disregard and agency-first source ordering', async () => {
  // 1-person US-MD adult expansion: 138% + 5% disregard = 143% of $1,304 FPL = $1,865/mo.
  const put = await call('PUT', '/v1/staff/cases/C-1001/eligibility-profile', {
    jurisdictionCode: 'US-MD',
    pathway: 'magi',
    medicaidCategory: 'adult_expansion',
    householdSize: 1,
    applicantAge: 34,
    monthlyEarnedIncome: 1850,
    monthlyUnearnedIncome: 0,
  }, adminCookie);
  assert.equal(put.status, 200);

  const run = await call('POST', '/v1/staff/cases/C-1001/ex-parte-renewal', {
    programCode: 'MEDICAID',
  }, adminCookie);
  assert.equal(run.status, 200);
  const det = run.body.determination;
  assert.equal(det.outcome, 'ex_parte_renewed');
  assert.equal(det.pathway, 'magi');
  assert.equal(det.z3Proof.proofVerified, true);
  assert.equal(det.z3Proof.uniqueness, 'unsat');
  assert.match(det.z3Proof.solverVersion, /^5\./);
  assert.equal(det.z3Proof.model.effective_fpl_pct, 143);
  assert.equal(det.sourcesChecked[0].order, 1);
  assert.match(det.sourcesChecked[0].source, /Agency eligibility profile/);
  assert.equal(det.sourcesChecked[2].order, 3);
  assert.match(det.sourcesChecked[2].source, /Approved community partner/);

  // Above 143% FPL ($1,865) -> ineligible.
  await call('PUT', '/v1/staff/cases/C-1001/eligibility-profile', { monthlyEarnedIncome: 1950 }, adminCookie);
  const over = await call('POST', '/v1/staff/cases/C-1001/ex-parte-renewal', { programCode: 'MEDICAID' }, adminCookie);
  assert.equal(over.status, 200);
  assert.equal(over.body.determination.outcome, 'ineligible');
  assert.equal(over.body.determination.z3Proof.proofVerified, true);
});

test('agency-held administrative exclusions and conflicting facts control ex parte renewal before partner records', async () => {
  await call('PUT', '/v1/staff/cases/C-EX-1/eligibility-profile', {
    jurisdictionCode: 'US-MD',
    pathway: 'magi',
    medicaidCategory: 'adult_expansion',
    householdSize: 1,
    applicantAge: 40,
    monthlyEarnedIncome: 1100,
  }, adminCookie);

  const fact = await call('POST', '/v1/staff/cases/C-EX-1/agency-facts', {
    factKind: 'admin_exclusion',
    factCode: 'mandatory_eligibility_group',
    sourceName: 'State MMIS Eligibility Master',
    verificationStatus: 'verified',
  }, adminCookie);
  assert.equal(fact.status, 201);

  const run = await call('POST', '/v1/staff/cases/C-EX-1/ex-parte-renewal', { programCode: 'MEDICAID' }, adminCookie);
  assert.equal(run.status, 200);
  assert.equal(run.body.determination.outcome, 'excluded');
  assert.equal(run.body.determination.z3Proof.proofVerified, true);
  assert.match(run.body.determination.controllingAuthority, /435\.553\(a\)\(3\)/);

  // Add a conflicting agency income fact -> must stop for focused request (additional_info_needed).
  await call('POST', '/v1/staff/cases/C-EX-1/agency-facts', {
    factKind: 'income_verification',
    factCode: 'swica_wage_mismatch',
    sourceName: 'State Wage Records (SWICA)',
    verificationStatus: 'conflicting',
  }, adminCookie);
  const conflict = await call('POST', '/v1/staff/cases/C-EX-1/ex-parte-renewal', { programCode: 'MEDICAID' }, adminCookie);
  assert.equal(conflict.status, 200);
  assert.equal(conflict.body.determination.outcome, 'additional_info_needed');
  assert.ok(conflict.body.determination.missingInformation.length >= 1);
});

test('live Z3 Non-MAGI Medicaid enforces resource tests in US-MD, SSI categorical link, and CA asset-test elimination', async () => {
  // US-MD Non-MAGI individual resource limit is $2,500 -> $4,000 resources fails.
  await call('PUT', '/v1/staff/cases/C-NM-1/eligibility-profile', {
    jurisdictionCode: 'US-MD',
    pathway: 'non_magi',
    medicaidCategory: 'aged',
    householdSize: 1,
    applicantAge: 68,
    monthlyEarnedIncome: 0,
    monthlyUnearnedIncome: 1100,
    countableResources: 4000,
    medicareEnrolled: true,
    ssiRecipient: false,
  }, adminCookie);
  const mdOverRes = await call('POST', '/v1/staff/cases/C-NM-1/ex-parte-renewal', { programCode: 'MEDICAID' }, adminCookie);
  assert.equal(mdOverRes.status, 200);
  assert.equal(mdOverRes.body.determination.pathway, 'non_magi');
  assert.equal(mdOverRes.body.determination.outcome, 'ineligible');
  assert.equal(mdOverRes.body.determination.z3Proof.proofVerified, true);

  // Same profile in US-CA (Medi-Cal eliminated asset test) -> ex_parte_renewed.
  const caRun = await call('POST', '/v1/staff/cases/C-NM-1/ex-parte-renewal', {
    programCode: 'MEDICAID',
    jurisdictionCode: 'US-CA',
  }, adminCookie);
  assert.equal(caRun.status, 200);
  assert.equal(caRun.body.determination.outcome, 'ex_parte_renewed');
  assert.equal(caRun.body.determination.z3Proof.proofVerified, true);

  // SSI recipient -> categorical Non-MAGI ex parte renewal under 42 CFR 435.120.
  await call('PUT', '/v1/staff/cases/C-NM-1/eligibility-profile', { ssiRecipient: true }, adminCookie);
  const ssiRun = await call('POST', '/v1/staff/cases/C-NM-1/ex-parte-renewal', { programCode: 'MEDICAID' }, adminCookie);
  assert.equal(ssiRun.status, 200);
  assert.equal(ssiRun.body.determination.outcome, 'ex_parte_renewed');
  assert.match(ssiRun.body.determination.controllingAuthority, /435\.120/);
});

test('live Z3 SNAP benefit verification and jurisdiction-scoped eligibility enforcement', async () => {
  await call('PUT', '/v1/staff/cases/C-SNAP-1/eligibility-profile', {
    jurisdictionCode: 'US-PA-PHL',
    pathway: 'magi',
    householdSize: 2,
    applicantAge: 35,
    monthlyEarnedIncome: 1400,
    monthlyUnearnedIncome: 0,
    shelterCosts: 950,
  }, adminCookie);

  const snap = await call('POST', '/v1/staff/cases/C-SNAP-1/ex-parte-renewal', { programCode: 'SNAP' }, adminCookie);
  assert.equal(snap.status, 200);
  assert.equal(snap.body.determination.outcome, 'eligible');
  assert.equal(snap.body.determination.z3Proof.proofVerified, true);
  assert.ok(snap.body.determination.z3Proof.model.benefit > 0);

  // Without residency verification on file, PHL_CITY_ID deterministically proves additional_info_needed in Z3.
  const cityIdMissing = await call('POST', '/v1/staff/cases/C-SNAP-1/ex-parte-renewal', { programCode: 'PHL_CITY_ID' }, adminCookie);
  assert.equal(cityIdMissing.status, 200);
  assert.equal(cityIdMissing.body.determination.outcome, 'additional_info_needed');
  assert.equal(cityIdMissing.body.determination.z3Proof.proofVerified, true);
  assert.equal(cityIdMissing.body.determination.z3Proof.uniqueness, 'unsat');

  // Jurisdiction-scoped program enforces scope (CA_CALEITC not eligible in US-PA-PHL).
  const caOnly = await call('POST', '/v1/staff/cases/C-SNAP-1/ex-parte-renewal', { programCode: 'CA_CALEITC' }, adminCookie);
  assert.equal(caOnly.status, 200);
  assert.equal(caOnly.body.determination.outcome, 'ineligible');
});

test('live Z3 PHL_CITY_ID proves residency, minimum age 13, guardian consent under 14, and jurisdiction scope', async () => {
  // High income still eligible — no income test for PHL City ID.
  await call('PUT', '/v1/staff/cases/C-PHL-ID/eligibility-profile', {
    jurisdictionCode: 'US-PA-PHL',
    applicantAge: 28,
    monthlyEarnedIncome: 12000,
    isPhiladelphiaResident: true,
    guardianConsentPresent: false,
  }, adminCookie);

  const adultOk = await call('POST', '/v1/staff/cases/C-PHL-ID/ex-parte-renewal', { programCode: 'PHL_CITY_ID' }, adminCookie);
  assert.equal(adultOk.status, 200);
  assert.equal(adultOk.body.determination.outcome, 'eligible');
  assert.equal(adultOk.body.determination.z3Proof.proofVerified, true);
  assert.equal(adultOk.body.determination.z3Proof.uniqueness, 'unsat');
  assert.equal(adultOk.body.determination.z3Proof.model.outcome_code, 0);

  // Boundary: age 14 requires no guardian consent.
  await call('PUT', '/v1/staff/cases/C-PHL-ID/eligibility-profile', { applicantAge: 14, guardianConsentPresent: false }, adminCookie);
  const age14 = await call('POST', '/v1/staff/cases/C-PHL-ID/ex-parte-renewal', { programCode: 'PHL_CITY_ID' }, adminCookie);
  assert.equal(age14.status, 200);
  assert.equal(age14.body.determination.outcome, 'eligible');
  assert.equal(age14.body.determination.z3Proof.proofVerified, true);

  // Boundary: age 13 without guardian consent -> additional_info_needed (Z3 outcome_code = 3).
  await call('PUT', '/v1/staff/cases/C-PHL-ID/eligibility-profile', { applicantAge: 13, guardianConsentPresent: false }, adminCookie);
  const age13NoConsent = await call('POST', '/v1/staff/cases/C-PHL-ID/ex-parte-renewal', { programCode: 'PHL_CITY_ID' }, adminCookie);
  assert.equal(age13NoConsent.status, 200);
  assert.equal(age13NoConsent.body.determination.outcome, 'additional_info_needed');
  assert.equal(age13NoConsent.body.determination.z3Proof.proofVerified, true);
  assert.equal(age13NoConsent.body.determination.z3Proof.model.outcome_code, 3);
  assert.ok(age13NoConsent.body.determination.missingInformation.some((m) => m.item === 'guardian_consent'));

  // Boundary: age 13 WITH guardian consent -> eligible (Z3 outcome_code = 0).
  await call('PUT', '/v1/staff/cases/C-PHL-ID/eligibility-profile', { applicantAge: 13, guardianConsentPresent: true }, adminCookie);
  const age13WithConsent = await call('POST', '/v1/staff/cases/C-PHL-ID/ex-parte-renewal', { programCode: 'PHL_CITY_ID' }, adminCookie);
  assert.equal(age13WithConsent.status, 200);
  assert.equal(age13WithConsent.body.determination.outcome, 'eligible');
  assert.equal(age13WithConsent.body.determination.z3Proof.proofVerified, true);

  // Boundary: age 12 (< 13 minimum) -> ineligible even with guardian consent (Z3 outcome_code = 2).
  await call('PUT', '/v1/staff/cases/C-PHL-ID/eligibility-profile', { applicantAge: 12, guardianConsentPresent: true }, adminCookie);
  const age12 = await call('POST', '/v1/staff/cases/C-PHL-ID/ex-parte-renewal', { programCode: 'PHL_CITY_ID' }, adminCookie);
  assert.equal(age12.status, 200);
  assert.equal(age12.body.determination.outcome, 'ineligible');
  assert.equal(age12.body.determination.z3Proof.proofVerified, true);
  assert.equal(age12.body.determination.z3Proof.model.outcome_code, 2);

  // Non-resident -> ineligible (Z3 outcome_code = 1).
  await call('PUT', '/v1/staff/cases/C-PHL-ID/eligibility-profile', { applicantAge: 28, isPhiladelphiaResident: false }, adminCookie);
  const nonResident = await call('POST', '/v1/staff/cases/C-PHL-ID/ex-parte-renewal', { programCode: 'PHL_CITY_ID' }, adminCookie);
  assert.equal(nonResident.status, 200);
  assert.equal(nonResident.body.determination.outcome, 'ineligible');
  assert.equal(nonResident.body.determination.z3Proof.proofVerified, true);
  assert.equal(nonResident.body.determination.z3Proof.model.outcome_code, 1);

  // Out-of-jurisdiction case -> Z3 proves ineligible (outcome_code = 5).
  const outOfJuris = await call('POST', '/v1/staff/cases/C-PHL-ID/ex-parte-renewal', {
    programCode: 'PHL_CITY_ID',
    jurisdictionCode: 'US-MD',
  }, adminCookie);
  assert.equal(outOfJuris.status, 200);
  assert.equal(outOfJuris.body.determination.outcome, 'ineligible');
  assert.equal(outOfJuris.body.determination.z3Proof.proofVerified, true);
  assert.equal(outOfJuris.body.determination.z3Proof.model.outcome_code, 5);
});

test('live Z3 PHL_HOMESTEAD proves owner-occupancy, $100,000 exemption amount, and agency-fact verification', async () => {
  await call('PUT', '/v1/staff/cases/C-PHL-HOME/eligibility-profile', {
    jurisdictionCode: 'US-PA-PHL',
    applicantAge: 45,
    monthlyEarnedIncome: 15000, // No income limit for Homestead Exemption
  }, adminCookie);

  // Missing owner-occupancy verification -> additional_info_needed (Z3 outcome_code = 2).
  const missing = await call('POST', '/v1/staff/cases/C-PHL-HOME/ex-parte-renewal', { programCode: 'PHL_HOMESTEAD' }, adminCookie);
  assert.equal(missing.status, 200);
  assert.equal(missing.body.determination.outcome, 'additional_info_needed');
  assert.equal(missing.body.determination.z3Proof.proofVerified, true);
  assert.equal(missing.body.determination.z3Proof.model.applied_exemption_dollars, 0);

  // Non-owner-occupied -> ineligible (Z3 outcome_code = 1, $0 exemption).
  await call('PUT', '/v1/staff/cases/C-PHL-HOME/eligibility-profile', { isOwnerOccupied: false }, adminCookie);
  const renter = await call('POST', '/v1/staff/cases/C-PHL-HOME/ex-parte-renewal', { programCode: 'PHL_HOMESTEAD' }, adminCookie);
  assert.equal(renter.status, 200);
  assert.equal(renter.body.determination.outcome, 'ineligible');
  assert.equal(renter.body.determination.z3Proof.proofVerified, true);
  assert.equal(renter.body.determination.z3Proof.model.applied_exemption_dollars, 0);

  // Verified OPA owner-occupancy agency fact overrides profile -> eligible with $100,000 exemption.
  const opaFact = await call('POST', '/v1/staff/cases/C-PHL-HOME/agency-facts', {
    programCode: 'PHL_HOMESTEAD',
    factKind: 'residency_verification',
    factCode: 'opa_owner_occupied_primary_residence',
    factValue: { isOwnerOccupied: true },
    sourceName: 'Philadelphia Office of Property Assessment (OPA)',
    verificationStatus: 'verified',
  }, adminCookie);
  assert.equal(opaFact.status, 201);

  const eligible = await call('POST', '/v1/staff/cases/C-PHL-HOME/ex-parte-renewal', { programCode: 'PHL_HOMESTEAD' }, adminCookie);
  assert.equal(eligible.status, 200);
  assert.equal(eligible.body.determination.outcome, 'eligible');
  assert.equal(eligible.body.determination.z3Proof.proofVerified, true);
  assert.equal(eligible.body.determination.z3Proof.uniqueness, 'unsat');
  assert.equal(eligible.body.determination.z3Proof.model.applied_exemption_dollars, 100000);
  assert.equal(eligible.body.determination.z3Proof.model.applied_exemption_cents, 10000000);
});

test('live Z3 PHL_BIRT_EXEMPT proves $100,000 gross receipts boundaries, business nexus, and exempt/taxable split', async () => {
  await call('PUT', '/v1/staff/cases/C-PHL-BIRT/eligibility-profile', {
    jurisdictionCode: 'US-PA-PHL',
    applicantAge: 38,
  }, adminCookie);

  // Missing gross receipts -> additional_info_needed (Z3 outcome_code = 3).
  const missing = await call('POST', '/v1/staff/cases/C-PHL-BIRT/ex-parte-renewal', { programCode: 'PHL_BIRT_EXEMPT' }, adminCookie);
  assert.equal(missing.status, 200);
  assert.equal(missing.body.determination.outcome, 'additional_info_needed');
  assert.equal(missing.body.determination.z3Proof.proofVerified, true);
  assert.equal(missing.body.determination.z3Proof.model.outcome_code, 3);

  // Boundary: exactly $100,000 gross receipts -> eligible ($100,000 exempt, $0 taxable).
  await call('PUT', '/v1/staff/cases/C-PHL-BIRT/eligibility-profile', {
    isPhiladelphiaBusiness: true,
    businessGrossReceiptsAnnual: 100000,
  }, adminCookie);
  const atBoundary = await call('POST', '/v1/staff/cases/C-PHL-BIRT/ex-parte-renewal', { programCode: 'PHL_BIRT_EXEMPT' }, adminCookie);
  assert.equal(atBoundary.status, 200);
  assert.equal(atBoundary.body.determination.outcome, 'eligible');
  assert.equal(atBoundary.body.determination.z3Proof.proofVerified, true);
  assert.equal(atBoundary.body.determination.z3Proof.uniqueness, 'unsat');
  assert.equal(atBoundary.body.determination.z3Proof.model.exempt_receipts_dollars, 100000);
  assert.equal(atBoundary.body.determination.z3Proof.model.taxable_receipts_dollars, 0);

  // Boundary: $100,001 gross receipts ($1 over threshold) -> ineligible ($100,000 exempt, $1 taxable).
  await call('PUT', '/v1/staff/cases/C-PHL-BIRT/eligibility-profile', {
    businessGrossReceiptsAnnual: 100001,
  }, adminCookie);
  const overBoundary = await call('POST', '/v1/staff/cases/C-PHL-BIRT/ex-parte-renewal', { programCode: 'PHL_BIRT_EXEMPT' }, adminCookie);
  assert.equal(overBoundary.status, 200);
  assert.equal(overBoundary.body.determination.outcome, 'ineligible');
  assert.equal(overBoundary.body.determination.z3Proof.proofVerified, true);
  assert.equal(overBoundary.body.determination.z3Proof.model.outcome_code, 1);
  assert.equal(overBoundary.body.determination.z3Proof.model.exempt_receipts_dollars, 100000);
  assert.equal(overBoundary.body.determination.z3Proof.model.taxable_receipts_dollars, 1);

  // Non-Philadelphia business -> ineligible (Z3 outcome_code = 2).
  await call('PUT', '/v1/staff/cases/C-PHL-BIRT/eligibility-profile', {
    isPhiladelphiaBusiness: false,
    businessGrossReceiptsAnnual: 45000,
  }, adminCookie);
  const nonPhlBiz = await call('POST', '/v1/staff/cases/C-PHL-BIRT/ex-parte-renewal', { programCode: 'PHL_BIRT_EXEMPT' }, adminCookie);
  assert.equal(nonPhlBiz.status, 200);
  assert.equal(nonPhlBiz.body.determination.outcome, 'ineligible');
  assert.equal(nonPhlBiz.body.determination.z3Proof.proofVerified, true);
  assert.equal(nonPhlBiz.body.determination.z3Proof.model.outcome_code, 2);

  // Verified Philadelphia Revenue agency fact supplying gross receipts below threshold -> eligible.
  await call('PUT', '/v1/staff/cases/C-PHL-BIRT/eligibility-profile', {
    isPhiladelphiaBusiness: true,
    businessGrossReceiptsAnnual: null,
  }, adminCookie);
  const revFact = await call('POST', '/v1/staff/cases/C-PHL-BIRT/agency-facts', {
    programCode: 'PHL_BIRT_EXEMPT',
    factKind: 'income_verification',
    factCode: 'phl_birt_gross_receipts',
    factValue: { annualGrossReceipts: 72500, isPhiladelphiaBusiness: true },
    sourceName: 'Philadelphia Department of Revenue BIRT Filing',
    verificationStatus: 'verified',
  }, adminCookie);
  assert.equal(revFact.status, 201);

  const fromFact = await call('POST', '/v1/staff/cases/C-PHL-BIRT/ex-parte-renewal', { programCode: 'PHL_BIRT_EXEMPT' }, adminCookie);
  assert.equal(fromFact.status, 200);
  assert.equal(fromFact.body.determination.outcome, 'eligible');
  assert.equal(fromFact.body.determination.z3Proof.proofVerified, true);
  assert.equal(fromFact.body.determination.z3Proof.model.exempt_receipts_dollars, 72500);
  assert.equal(fromFact.body.determination.z3Proof.model.taxable_receipts_dollars, 0);
});

test('program-access isolation blocks SNAP-only staff from Medicaid renewals, Medicaid determinations, and VITA', async () => {
  const medRefused = await call('POST', '/v1/staff/cases/C-1001/ex-parte-renewal', { programCode: 'MEDICAID' }, snapOnlyCookie);
  assert.equal(medRefused.status, 403);

  const vitaRefused = await call('GET', '/v1/staff/vita/returns', null, snapOnlyCookie);
  assert.equal(vitaRefused.status, 403);

  const dets = await call('GET', '/v1/staff/cases/C-1001/determinations', null, snapOnlyCookie);
  assert.equal(dets.status, 200);
  assert.equal(dets.body.determinations.filter((d) => d.programCode === 'MEDICAID').length, 0);

  // Monthly case record export includes eligibilityProfile, agencyEligibilityFacts, and exParteDeterminations.
  const record = await call('GET', '/v1/staff/cases/C-1001/months/2027-03/record', null, adminCookie);
  assert.equal(record.status, 200);
  assert.ok(record.body.eligibilityProfile);
  assert.ok(Array.isArray(record.body.exParteDeterminations));
  assert.ok(record.body.exParteDeterminations.length >= 1);
});

test('VITA tax workflow enforces IRS Link & Learn cert gate, Z3 EITC proof, separation of duties, consent, and FTI redaction', async () => {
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

  // Record Basic cert for director (preparer) and Advanced cert for vitareviewer.
  const c1 = await call('POST', '/v1/staff/vita/certifications', {
    username: 'director',
    certificationTier: 'advanced',
    expiresOn: '2027-04-15',
  }, adminCookie);
  assert.equal(c1.status, 201);
  const c2 = await call('POST', '/v1/staff/vita/certifications', {
    username: 'vitareviewer',
    certificationTier: 'advanced',
    expiresOn: '2027-04-15',
  }, adminCookie);
  assert.equal(c2.status, 201);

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

  // Calculate federal + Maryland Form 502 + live Z3 EITC verification.
  const calc = await call('POST', `/v1/staff/vita/returns/${returnId}/calculate`, {}, adminCookie);
  assert.equal(calc.status, 200);
  assert.equal(calc.body.taxReturn.status, 'calculated');
  assert.ok(calc.body.taxReturn.calculation.credits.eitc > 0);
  assert.ok(calc.body.taxReturn.calculation.stateTax.marylandEitc > 0);
  assert.equal(calc.body.taxReturn.z3CreditVerification.proofVerified, true);
  assert.equal(calc.body.taxReturn.z3CreditVerification.eligibleByZ3, true);

  // Separation of duties: preparer (director) cannot quality-review their own return.
  const selfReview = await call('POST', `/v1/staff/vita/returns/${returnId}/quality-review`, { notes: 'self check' }, adminCookie);
  assert.equal(selfReview.status, 422);
  assert.equal(selfReview.body.code, 'SEPARATION_OF_DUTIES_VIOLATION');

  // Cannot queue for e-file before independent quality review.
  const earlyQueue = await call('POST', `/v1/staff/vita/returns/${returnId}/queue-efile`, {
    consentAccepted: true,
    signerName: 'Jane Taxpayer',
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
    consentAccepted: true,
    signerName: 'Jane Taxpayer',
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
