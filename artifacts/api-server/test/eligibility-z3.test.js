// Live Z3 unified rule-package engine, paused unverified defaults, agency-first source ordering,
// program-access isolation, VITA tax workflows (IRS certification gate, published Z3 rule proof,
// separation of duties, consent, FTI redaction), and audit-log integrity.
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {handle} from '../src/partner-reporting/routes.js';
import {checkAuditLog} from '../src/partner-reporting/audit-log.js';
import {
  PHL_PROGRAM_RULES,
  PROGRAM_CATALOG,
  STATE_EITC_RULES_2025,
  monthlyFplDollars,
} from '../src/eligibility/program-catalog.js';
import {closeZ3Pool, runZ3} from '../src/eligibility/z3-engine.js';
import {
  DEFAULT_TEST_AGENCY,
  provisionAgencyAdmin,
  provisionTestAgency,
  signInAgencyAdmin,
} from './agency-fixture.js';

let pg;
let q;
const env = {
  OWNER_SETUP_CODE: crypto.randomBytes(24).toString('hex'),
  PUBLIC_ORIGIN: 'https://portal.test',
  AGENCY_KEY: DEFAULT_TEST_AGENCY.agencyKey,
};
let adminCookie;
let snapOnlyCookie;
let reviewerCookie;

async function call(method, path, body, cookie) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  return handle(
    {method, path, body, headers, ip: '127.0.0.1', agencyKey: env.AGENCY_KEY},
    q,
    env,
  );
}

async function publishRulePackage(definition, source) {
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
    source,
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
          reason:
            'Verified against official primary statutory and regulatory text.',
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
  return pkgId;
}

before(async () => {
  pg = new PGlite();
  const rawQ = async (text, params = []) => (await pg.query(text, params)).rows;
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
    password: 'correct horse battery staple z3',
    programs: ['snap', 'medicaid'],
  });
  adminCookie = (
    await signInAgencyAdmin(q, env, {
      agencyKey: env.AGENCY_KEY,
      username: 'director',
      password: 'correct horse battery staple z3',
    })
  ).cookie;

  const cw = await call(
    'POST',
    '/v1/staff/users',
    {
      username: 'snapworker',
      displayName: 'SNAP Worker',
      role: 'caseworker',
      programs: ['snap'],
    },
    adminCookie,
  );
  assert.equal(cw.status, 201);
  const cwSignIn = await call('POST', '/v1/staff/sign-in', {
    username: 'snapworker',
    password: cw.body.temporaryPassword,
  });
  snapOnlyCookie = cwSignIn.headers['Set-Cookie'].split(';')[0];
  const cwPwd = await call(
    'POST',
    '/v1/staff/password',
    {
      currentPassword: cw.body.temporaryPassword,
      newPassword: 'amber cedar harbor lantern quartz',
    },
    snapOnlyCookie,
  );
  assert.equal(cwPwd.status, 200);

  const rev = await call(
    'POST',
    '/v1/staff/users',
    {
      username: 'vitareviewer',
      displayName: 'VITA Quality Reviewer',
      role: 'vita_quality_reviewer',
      programs: ['vita'],
    },
    adminCookie,
  );
  assert.equal(rev.status, 201);
  const revSignIn = await call('POST', '/v1/staff/sign-in', {
    username: 'vitareviewer',
    password: rev.body.temporaryPassword,
  });
  reviewerCookie = revSignIn.headers['Set-Cookie'].split(';')[0];
  const revPwd = await call(
    'POST',
    '/v1/staff/password',
    {
      currentPassword: rev.body.temporaryPassword,
      newPassword: 'velvet orchid compass meadow flint',
    },
    reviewerCookie,
  );
  assert.equal(revPwd.status, 200);
});

after(async () => {
  await pg.close();
  await closeZ3Pool();
});

test('public eligibility catalog exposes all 41 jawn_iee program codes, jurisdiction units, and admin exclusions', async () => {
  const res = await call('GET', '/v1/eligibility/programs');
  assert.equal(res.status, 200);
  assert.equal(res.body.programCount, 41);
  assert.equal(res.body.programs.length, 41);
  assert.equal(PROGRAM_CATALOG.length, 41);
  const codes = new Set(res.body.programs.map(p => p.code));
  for (const required of [
    'MEDICAID',
    'SNAP',
    'VITA',
    'EITC',
    'CTC',
    'CA_CALEITC',
    'PHL_BSRP',
    'PHL_CITY_ID',
    'PHL_HOMESTEAD',
    'PHL_BIRT_EXEMPT',
    'PA_PACE',
    'SSI',
  ]) {
    assert.ok(codes.has(required), `missing program code ${required}`);
  }
  const unitTypes = new Set(res.body.jurisdictions.map(j => j.unitType));
  assert.ok(unitTypes.has('municipality'));
  assert.ok(unitTypes.has('district'));
  const taxFreeze = res.body.programs.find(
    program => program.code === 'PHL_TAX_FREEZE',
  );
  assert.equal(taxFreeze.agencyFactSchemas.length, 1);
  assert.equal(
    taxFreeze.agencyFactSchemas[0].factCode,
    'phl_tax_freeze_rule_facts',
  );
  assert.deepEqual(
    taxFreeze.agencyFactSchemas[0].fields.map(field => field.name),
    [
      'annualGrossHouseholdIncomeDollars',
      'married',
      'primaryResidence',
      'ownerOccupied',
      'noOtherPrimaryResidence',
      'currentAnnualPropertyTaxDollars',
      'frozenAnnualPropertyTaxDollars',
    ],
  );
  assert.equal(
    taxFreeze.agencyFactSchemas[0].fields.some(
      field => field.name === 'delinquentPropertyTaxes',
    ),
    false,
  );
  assert.ok(res.body.agencyWideFactSchemas.length > 0);
  assert.equal(
    taxFreeze.fullName,
    'Philadelphia Low-Income Real Estate Tax Freeze (LITX)',
  );
  assert.match(taxFreeze.authority, /Philadelphia Code Chapter 19-4600/);
});

test('staff Medicaid renewal uses a unique Z3 proof and blocks conflicting facts', async () => {
  await call(
    'PUT',
    '/v1/staff/cases/C-1001/eligibility-profile',
    {
      jurisdictionCode: 'US-MD',
      pathway: 'magi',
      medicaidCategory: 'adult_expansion',
      householdSize: 1,
      applicantAge: 34,
      monthlyEarnedIncome: 1850,
      monthlyUnearnedIncome: 0,
    },
    adminCookie,
  );

  const run = await call(
    'POST',
    '/v1/staff/cases/C-1001/ex-parte-renewal',
    {programCode: 'MEDICAID'},
    adminCookie,
  );
  assert.equal(run.status, 200);
  assert.equal(run.body.determination.outcome, 'ex_parte_renewed');
  assert.equal(run.body.determination.z3Proof.proofVerified, true);
  assert.equal(run.body.determination.z3Proof.uniqueness, 'unsat');

  await call(
    'PUT',
    '/v1/staff/cases/C-1001/eligibility-profile',
    {monthlyEarnedIncome: 1950},
    adminCookie,
  );
  const over = await call(
    'POST',
    '/v1/staff/cases/C-1001/ex-parte-renewal',
    {programCode: 'MEDICAID'},
    adminCookie,
  );
  assert.equal(over.status, 200);
  assert.equal(over.body.determination.outcome, 'ineligible');
  assert.equal(over.body.determination.z3Proof.proofVerified, true);

  await call(
    'PUT',
    '/v1/staff/cases/C-EX-1/eligibility-profile',
    {
      jurisdictionCode: 'US-MD',
      pathway: 'magi',
      medicaidCategory: 'adult_expansion',
      householdSize: 1,
      applicantAge: 40,
      monthlyEarnedIncome: 1100,
    },
    adminCookie,
  );
  await call(
    'POST',
    '/v1/staff/cases/C-EX-1/agency-facts',
    {
      factKind: 'admin_exclusion',
      factCode: 'mandatory_eligibility_group',
      sourceName: 'State MMIS Eligibility Master',
      verificationStatus: 'verified',
    },
    adminCookie,
  );
  const excluded = await call(
    'POST',
    '/v1/staff/cases/C-EX-1/ex-parte-renewal',
    {programCode: 'MEDICAID'},
    adminCookie,
  );
  assert.equal(excluded.body.determination.outcome, 'excluded');
  assert.equal(excluded.body.determination.z3Proof.proofVerified, true);

  await call(
    'POST',
    '/v1/staff/cases/C-EX-1/agency-facts',
    {
      factKind: 'income_verification',
      factCode: 'swica_wage_mismatch',
      sourceName: 'State Wage Records (SWICA)',
      verificationStatus: 'conflicting',
    },
    adminCookie,
  );
  const conflict = await call(
    'POST',
    '/v1/staff/cases/C-EX-1/ex-parte-renewal',
    {programCode: 'MEDICAID'},
    adminCookie,
  );
  assert.equal(conflict.body.determination.outcome, 'additional_info_needed');
  assert.ok(conflict.body.determination.missingInformation.length >= 1);
  assert.equal(conflict.body.determination.z3Proof.proofVerified, true);
});

test('program-access isolation blocks SNAP-only staff from Medicaid renewals, Medicaid determinations, and VITA', async () => {
  const medRefused = await call(
    'POST',
    '/v1/staff/cases/C-1001/ex-parte-renewal',
    {programCode: 'MEDICAID'},
    snapOnlyCookie,
  );
  assert.equal(medRefused.status, 403);

  const vitaRefused = await call(
    'GET',
    '/v1/staff/vita/returns',
    null,
    snapOnlyCookie,
  );
  assert.equal(vitaRefused.status, 403);

  const dets = await call(
    'GET',
    '/v1/staff/cases/C-1001/determinations',
    null,
    snapOnlyCookie,
  );
  assert.equal(dets.status, 200);
  assert.equal(
    dets.body.determinations.filter(d => d.programCode === 'MEDICAID').length,
    0,
  );

  const record = await call(
    'GET',
    '/v1/staff/cases/C-1001/months/2027-03/record',
    null,
    adminCookie,
  );
  assert.equal(record.status, 200);
  assert.ok(record.body.eligibilityProfile);
  assert.ok(Array.isArray(record.body.exParteDeterminations));
  assert.ok(record.body.exParteDeterminations.length >= 1);
});

test('VITA tax workflow enforces IRS Link & Learn cert gate, published Z3 tax proof, separation of duties, consent, and FTI redaction', async () => {
  // Without IRS Link & Learn certification -> refused 403.
  const blocked = await call(
    'POST',
    '/v1/staff/vita/returns',
    {
      caseId: 'C-1001',
      jurisdictionCode: 'US-MD',
      taxYear: 2026,
      filingStatus: 'head_of_household',
      returnData: {
        wages: 24000,
        federalWithholding: 1800,
        qualifyingChildren: 1,
        marylandCounty: 'baltimore_city',
      },
    },
    adminCookie,
  );
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'IRS_CERT_REQUIRED');

  // Record Advanced certs for director (preparer) and vitareviewer.
  assert.equal(
    (
      await call(
        'POST',
        '/v1/staff/vita/certifications',
        {
          username: 'director',
          certificationTier: 'advanced',
          expiresOn: '2027-04-15',
        },
        adminCookie,
      )
    ).status,
    201,
  );
  assert.equal(
    (
      await call(
        'POST',
        '/v1/staff/vita/certifications',
        {
          username: 'vitareviewer',
          certificationTier: 'advanced',
          expiresOn: '2027-04-15',
        },
        adminCookie,
      )
    ).status,
    201,
  );

  // A return without a jurisdiction is rejected, never defaulted to Maryland.
  for (const jurisdictionCode of [undefined, '', '   ']) {
    const missing = await call(
      'POST',
      '/v1/staff/vita/returns',
      {
        caseId: 'C-1001',
        ...(jurisdictionCode === undefined ? {} : {jurisdictionCode}),
        taxYear: 2026,
        filingStatus: 'single',
        returnData: {wages: 24000},
      },
      adminCookie,
    );
    assert.equal(missing.status, 422);
    assert.equal(
      missing.body.error,
      'Choose a jurisdiction for this return. No jurisdiction is assumed.',
    );
  }

  // Create a return with the IRS VITA filing-season deletion policy.
  const created = await call(
    'POST',
    '/v1/staff/vita/returns',
    {
      caseId: 'C-1001',
      jurisdictionCode: 'US-MD',
      taxYear: 2026,
      filingStatus: 'head_of_household',
      returnData: {
        wages: 24000,
        federalWithholding: 1800,
        qualifyingChildren: 1,
        marylandCounty: 'baltimore_city',
      },
    },
    adminCookie,
  );
  assert.equal(created.status, 201);
  assert.equal(
    created.body.taxReturn.retentionTag,
    'irs_vita_after_preparation_season',
  );
  const returnId = created.body.taxReturn.id;

  // Before a verified VITA rule package is published, calculation pauses with 409.
  const pausedCalc = await call(
    'POST',
    `/v1/staff/vita/returns/${returnId}/calculate`,
    {},
    adminCookie,
  );
  assert.equal(pausedCalc.status, 409);
  assert.equal(pausedCalc.body.code, 'RULE_PACKAGE_UNAVAILABLE');

  // Publish verified TY2026 US-MD VITA rule package.
  const vitaPkgId = await publishRulePackage(
    {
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
        {
          name: 'tax_year',
          type: 'integer',
          unit: 'YEAR',
          description: 'Tax year',
        },
        {
          name: 'wages_cents',
          type: 'integer',
          unit: 'USD_CENTS',
          description: 'W-2 wages in cents',
        },
        {
          name: 'federal_withholding_cents',
          type: 'integer',
          unit: 'USD_CENTS',
          description: 'Federal withholding in cents',
        },
        {
          name: 'qualifying_children',
          type: 'integer',
          unit: 'COUNT',
          description: 'Qualifying children',
        },
      ],
      outputs: [
        {
          name: 'eitc_eligible',
          type: 'boolean',
          unit: 'BOOLEAN',
          description: 'Federal EITC eligibility',
        },
        {
          name: 'eitc_cents',
          type: 'integer',
          unit: 'USD_CENTS',
          description: 'Federal EITC in cents',
        },
        {
          name: 'maryland_eitc_cents',
          type: 'integer',
          unit: 'USD_CENTS',
          description: 'Maryland EITC in cents',
        },
        {
          name: 'federal_refund_cents',
          type: 'integer',
          unit: 'USD_CENTS',
          description: 'Federal refund in cents',
        },
      ],
      expressions: {
        eitc_eligible: {
          op: 'and',
          values: [
            {
              op: 'gt',
              left: {op: 'fact', name: 'wages_cents'},
              right: {
                op: 'const',
                type: 'integer',
                unit: 'USD_CENTS',
                value: 0,
              },
            },
            {
              op: 'lte',
              left: {op: 'fact', name: 'wages_cents'},
              right: {
                op: 'const',
                type: 'integer',
                unit: 'USD_CENTS',
                value: 5043400,
              },
            },
            {
              op: 'gte',
              left: {op: 'fact', name: 'qualifying_children'},
              right: {op: 'const', type: 'integer', unit: 'COUNT', value: 1},
            },
          ],
        },
        eitc_cents: {
          op: 'if',
          condition: {
            op: 'and',
            values: [
              {
                op: 'gt',
                left: {op: 'fact', name: 'wages_cents'},
                right: {
                  op: 'const',
                  type: 'integer',
                  unit: 'USD_CENTS',
                  value: 0,
                },
              },
              {
                op: 'lte',
                left: {op: 'fact', name: 'wages_cents'},
                right: {
                  op: 'const',
                  type: 'integer',
                  unit: 'USD_CENTS',
                  value: 5043400,
                },
              },
              {
                op: 'gte',
                left: {op: 'fact', name: 'qualifying_children'},
                right: {op: 'const', type: 'integer', unit: 'COUNT', value: 1},
              },
            ],
          },
          then: {
            op: 'const',
            type: 'integer',
            unit: 'USD_CENTS',
            value: 422400,
          },
          else: {op: 'const', type: 'integer', unit: 'USD_CENTS', value: 0},
        },
        maryland_eitc_cents: {
          op: 'scale',
          value: {
            op: 'if',
            condition: {
              op: 'and',
              values: [
                {
                  op: 'gt',
                  left: {op: 'fact', name: 'wages_cents'},
                  right: {
                    op: 'const',
                    type: 'integer',
                    unit: 'USD_CENTS',
                    value: 0,
                  },
                },
                {
                  op: 'lte',
                  left: {op: 'fact', name: 'wages_cents'},
                  right: {
                    op: 'const',
                    type: 'integer',
                    unit: 'USD_CENTS',
                    value: 5043400,
                  },
                },
                {
                  op: 'gte',
                  left: {op: 'fact', name: 'qualifying_children'},
                  right: {
                    op: 'const',
                    type: 'integer',
                    unit: 'COUNT',
                    value: 1,
                  },
                },
              ],
            },
            then: {
              op: 'const',
              type: 'integer',
              unit: 'USD_CENTS',
              value: 422400,
            },
            else: {op: 'const', type: 'integer', unit: 'USD_CENTS', value: 0},
          },
          numerator: 45,
          denominator: 100,
        },
        federal_refund_cents: {
          op: 'add',
          left: {op: 'fact', name: 'federal_withholding_cents'},
          right: {
            op: 'if',
            condition: {
              op: 'and',
              values: [
                {
                  op: 'gt',
                  left: {op: 'fact', name: 'wages_cents'},
                  right: {
                    op: 'const',
                    type: 'integer',
                    unit: 'USD_CENTS',
                    value: 0,
                  },
                },
                {
                  op: 'lte',
                  left: {op: 'fact', name: 'wages_cents'},
                  right: {
                    op: 'const',
                    type: 'integer',
                    unit: 'USD_CENTS',
                    value: 5043400,
                  },
                },
                {
                  op: 'gte',
                  left: {op: 'fact', name: 'qualifying_children'},
                  right: {
                    op: 'const',
                    type: 'integer',
                    unit: 'COUNT',
                    value: 1,
                  },
                },
              ],
            },
            then: {
              op: 'const',
              type: 'integer',
              unit: 'USD_CENTS',
              value: 422400,
            },
            else: {op: 'const', type: 'integer', unit: 'USD_CENTS', value: 0},
          },
        },
      },
      examples: [
        {
          name: 'Eligible Maryland HOH return',
          facts: {
            tax_year: 2026,
            wages_cents: 2400000,
            federal_withholding_cents: 180000,
            qualifying_children: 1,
          },
          expectedOutputs: {
            eitc_eligible: true,
            eitc_cents: 422400,
            maryland_eitc_cents: 190080,
            federal_refund_cents: 602400,
          },
        },
      ],
    },
    {
      sourceUrl: 'https://www.irs.gov/pub/irs-drop/rp-25-32.pdf',
      issuer: 'Internal Revenue Service & Comptroller of Maryland',
      title: 'Rev. Proc. 2025-32 & Md. Code Tax-Gen. 10-704',
      citation: '26 U.S.C. 32; Rev. Proc. 2025-32; Md. Code, Tax-Gen. 10-704',
      exactExcerpt:
        'Federal EITC and Maryland refundable EITC at 45 percent of the federal credit.',
      effectiveFrom: '2026-01-01',
      effectiveTo: '2026-12-31',
    },
  );

  // Calculate via published Z3 package.
  const calc = await call(
    'POST',
    `/v1/staff/vita/returns/${returnId}/calculate`,
    {},
    adminCookie,
  );
  assert.equal(calc.status, 200);
  assert.equal(calc.body.taxReturn.status, 'calculated');
  assert.equal(calc.body.taxReturn.rulePackageId, vitaPkgId);
  assert.equal(calc.body.taxReturn.calculation.outputs.eitc_cents, 422400);
  assert.equal(
    calc.body.taxReturn.calculation.outputs.maryland_eitc_cents,
    190080,
  );
  assert.equal(calc.body.taxReturn.z3CreditVerification.proofVerified, true);
  assert.equal(calc.body.taxReturn.z3CreditVerification.eligibleByZ3, true);

  // Separation of duties: preparer (director) cannot quality-review their own return.
  const selfReview = await call(
    'POST',
    `/v1/staff/vita/returns/${returnId}/quality-review`,
    {notes: 'self check'},
    adminCookie,
  );
  assert.equal(selfReview.status, 422);
  assert.equal(selfReview.body.code, 'SEPARATION_OF_DUTIES_VIOLATION');

  // Cannot queue for e-file before independent quality review.
  const earlyQueue = await call(
    'POST',
    `/v1/staff/vita/returns/${returnId}/queue-efile`,
    {
      consentAccepted: true,
      signerName: 'Jane Taxpayer',
    },
    adminCookie,
  );
  assert.equal(earlyQueue.status, 409);
  assert.equal(earlyQueue.body.code, 'QUALITY_REVIEW_REQUIRED');

  // Independent reviewer approves quality review.
  const qr = await call(
    'POST',
    `/v1/staff/vita/returns/${returnId}/quality-review`,
    {notes: 'Verified W-2 and EITC'},
    reviewerCookie,
  );
  assert.equal(qr.status, 200);
  assert.equal(qr.body.taxReturn.status, 'quality_reviewed');
  assert.equal(qr.body.taxReturn.reviewedBy, 'vitareviewer');

  // Queue for e-file with taxpayer consent + signature hash.
  const queued = await call(
    'POST',
    `/v1/staff/vita/returns/${returnId}/queue-efile`,
    {
      consentAccepted: true,
      signerName: 'Jane Taxpayer',
    },
    adminCookie,
  );
  assert.equal(queued.status, 200);
  assert.equal(queued.body.taxReturn.status, 'queued_efile');
  assert.equal(queued.body.taxReturn.taxpayerSignatureHash.length, 64);

  // Hash-chained audit log integrity check passes and contains no raw wages/FTI values.
  const auditCheck = await checkAuditLog(q);
  assert.equal(auditCheck.changedEntryIds.length, 0);
  const rawAudit = await q('select action, detail from audit_log');
  assert.ok(rawAudit.some(r => r.action === 'VITA_SOD_VIOLATION_DENIED'));
  assert.ok(rawAudit.some(r => r.action === 'EX_PARTE_DETERMINATION_RUN'));
  for (const entry of rawAudit) {
    assert.doesNotMatch(JSON.stringify(entry.detail), /24000/);
  }
});

test('all Philadelphia and Pennsylvania local rules prove boundary results and unique outputs in Z3', async () => {
  async function prove(programCode, facts, rules, expectedCode = 0) {
    const program = PROGRAM_CATALOG.find(entry => entry.code === programCode);
    const jurisdictionScope = program.jurisdictionScope;
    const result = await runZ3({
      kind: 'phl_program',
      facts: {
        jurisdictionCode:
          jurisdictionScope === 'US-PA' ? 'US-PA-PHL' : jurisdictionScope,
        agencyFactsVerified: true,
        conflictingOrStale: false,
        ...facts,
      },
      rules: {...rules, programCode, jurisdictionScope},
    });
    assert.equal(
      result.status,
      'sat',
      `${programCode} base model must be satisfiable`,
    );
    assert.equal(
      result.uniqueness,
      'unsat',
      `${programCode} must have one output`,
    );
    assert.equal(
      result.model.outcome_code,
      expectedCode,
      `${programCode} boundary result`,
    );
    return result.model;
  }
  const phl = {
    householdSize: 1,
    monthlyFplDollars: monthlyFplDollars(1, 'US-PA-PHL'),
  };

  const bsrp = await prove(
    'PHL_BSRP',
    {
      annualHouseholdIncomeDollars: 85900,
      isHomeowner: true,
      primaryResidence: true,
      noOtherResidentialProperty: true,
      propertyTaxesCurrent: true,
      waterBillCurrent: true,
      eligibleRepairEmergency: true,
      approvedRepairEstimateDollars: 4200,
    },
    PHL_PROGRAM_RULES.bsrp,
  );
  assert.equal(bsrp.annual_income_limit_dollars, 85900);
  assert.equal(bsrp.benefit_amount_dollars, 4200);
  await prove(
    'PHL_BSRP',
    {
      ...{annualHouseholdIncomeDollars: 85901},
      isHomeowner: true,
      primaryResidence: true,
      noOtherResidentialProperty: true,
      propertyTaxesCurrent: true,
      waterBillCurrent: true,
      eligibleRepairEmergency: true,
      approvedRepairEstimateDollars: 4200,
    },
    PHL_PROGRAM_RULES.bsrp,
    2,
  );

  const loop = await prove(
    'PHL_LOOP',
    {
      annualHouseholdIncomeDollars: 103050,
      ownerOccupiedYears: 10,
      qualifyingPurchaseAssistance: false,
      primaryResidence: true,
      propertyTaxesCurrentOrAgreement: true,
      enrolledBefore2023: false,
      oneYearAssessmentIncreaseBps: 5000,
      fiveYearAssessmentIncreaseBps: 0,
      priorYearAssessmentDollars: 100000,
      fiveYearLowAssessmentDollars: 90000,
      currentAssessmentDollars: 180000,
    },
    PHL_PROGRAM_RULES.loop,
  );
  assert.equal(loop.assessment_cap_dollars, 150000);
  assert.equal(loop.benefit_amount_dollars, 30000);
  const loopLegacy = await prove(
    'PHL_LOOP',
    {
      annualHouseholdIncomeDollars: 128850,
      ownerOccupiedYears: 5,
      qualifyingPurchaseAssistance: true,
      primaryResidence: true,
      propertyTaxesCurrentOrAgreement: true,
      enrolledBefore2023: true,
      oneYearAssessmentIncreaseBps: 0,
      fiveYearAssessmentIncreaseBps: 7500,
      priorYearAssessmentDollars: 100000,
      fiveYearLowAssessmentDollars: 80000,
      currentAssessmentDollars: 180000,
    },
    PHL_PROGRAM_RULES.loop,
  );
  assert.equal(loopLegacy.assessment_cap_dollars, 140000);
  assert.equal(loopLegacy.benefit_amount_dollars, 40000);

  const tapRules = {
    ...PHL_PROGRAM_RULES.tap,
    monthlyFplDollars: phl.monthlyFplDollars,
  };
  const tapInputs = {
    ...phl,
    pwdAccountHolder: true,
    monthlyWaterBillCents: 10000,
  };
  const tapScenarios = [
    { incomeFplPercent: 25, tier: 1, shareBasisPoints: 200 },
    { incomeFplPercent: 75, tier: 2, shareBasisPoints: 250 },
    { incomeFplPercent: 125, tier: 3, shareBasisPoints: 300 },
  ];
  for (const scenario of tapScenarios) {
    const annualIncomeCents =
      phl.monthlyFplDollars * 12 * scenario.incomeFplPercent;
    const tap = await prove(
      'PHL_TAP',
      { ...tapInputs, annualHouseholdIncomeCents: annualIncomeCents },
      tapRules,
    );
    const customerPaymentCents = Math.min(
      tapInputs.monthlyWaterBillCents,
      Math.max(
        tapRules.minimumMonthlyBillCents,
        Math.floor((annualIncomeCents * scenario.shareBasisPoints + 60000) / 120000),
      ),
    );
    assert.equal(tap.tap_tier, scenario.tier);
    assert.equal(tap.tap_monthly_customer_payment_cents, customerPaymentCents);
    assert.equal(
      tap.tap_monthly_benefit_cents,
      tapInputs.monthlyWaterBillCents - customerPaymentCents,
    );
  }

  for (const alias of ['PHL_TAP', 'PHL_SPLASH', 'PHL_WRAP']) {
    const tap = await prove(
      alias,
      {
        ...tapInputs,
        annualHouseholdIncomeCents: phl.monthlyFplDollars * 12 * 75,
      },
      tapRules,
    );
    assert.equal(tap.tap_tier, 2);
    assert.equal(tap.tap_monthly_customer_payment_cents, 2445);
    assert.equal(tap.tap_monthly_benefit_cents, 7555);
  }

  const tapThresholds = [
    { incomeCents: phl.monthlyFplDollars * 12 * 50, tier: 1, status: 0 },
    { incomeCents: phl.monthlyFplDollars * 12 * 50 + 1, tier: 2, status: 0 },
    { incomeCents: phl.monthlyFplDollars * 12 * 100, tier: 2, status: 0 },
    { incomeCents: phl.monthlyFplDollars * 12 * 100 + 1, tier: 3, status: 0 },
    { incomeCents: phl.monthlyFplDollars * 12 * 150, tier: 3, status: 0 },
    { incomeCents: phl.monthlyFplDollars * 12 * 150 + 1, tier: 0, status: 2 },
  ];
  for (const threshold of tapThresholds) {
    const tap = await prove(
      'PHL_TAP',
      { ...tapInputs, annualHouseholdIncomeCents: threshold.incomeCents },
      tapRules,
      threshold.status,
    );
    assert.equal(tap.tap_tier, threshold.tier);
    assert.equal(tap.outcome_code, threshold.status);
  }

  const tapMinimumBill = await prove(
    'PHL_TAP',
    {
      ...tapInputs,
      annualHouseholdIncomeCents: phl.monthlyFplDollars * 12 * 10,
    },
    tapRules,
  );
  assert.equal(
    tapMinimumBill.tap_monthly_customer_payment_cents,
    tapRules.minimumMonthlyBillCents,
  );

  const peco = await prove('PHL_UESF', {
    ...phl,
    monthlyHouseholdIncomeDollars: 1956,
    utilityCode: 1,
    hasTerminationNotice: true, serviceTerminated: false,
    utilityArrearsDollars: 300,
      grantInLast24Months: false,
  }, { ...PHL_PROGRAM_RULES.uesf, monthlyFplDollars: phl.monthlyFplDollars });
  assert.equal(peco.income_limit_fpl_percent, 150);
  assert.equal(peco.benefit_amount_dollars, 300);
  const pwd = await prove('PHL_UESF', {
    ...phl,
    monthlyHouseholdIncomeDollars: 3912,
    utilityCode: 2,
    hasTerminationNotice: false, serviceTerminated: false,
    utilityArrearsDollars: 75,
    grantInLast24Months: false,
  }, { ...PHL_PROGRAM_RULES.uesf, monthlyFplDollars: phl.monthlyFplDollars });
  assert.equal(pwd.income_limit_fpl_percent, 300);
  assert.equal(pwd.benefit_amount_dollars, 75);
  await prove('PHL_UESF', {
    ...phl,
    monthlyHouseholdIncomeDollars: 3912,
    utilityCode: 2,
    hasTerminationNotice: false, serviceTerminated: false,
    utilityArrearsDollars: 74,
    grantInLast24Months: false,
  }, { ...PHL_PROGRAM_RULES.uesf, monthlyFplDollars: phl.monthlyFplDollars }, 1);

  for (const scenario of [
    { utilityCode: 1, limit: PHL_PROGRAM_RULES.uesf.pecoGrantLimitDollars, income: 1956 },
    { utilityCode: 2, limit: PHL_PROGRAM_RULES.uesf.pwdGrantLimitDollars, income: 3912 },
  ]) {
    for (const arrears of [scenario.limit - 1, scenario.limit, scenario.limit + 1]) {
      const grant = await prove('PHL_UESF', {
        ...phl,
        monthlyHouseholdIncomeDollars: scenario.income,
        utilityCode: scenario.utilityCode,
        hasTerminationNotice: true,
        serviceTerminated: false,
        utilityArrearsDollars: arrears,
        grantInLast24Months: false,
      }, { ...PHL_PROGRAM_RULES.uesf, monthlyFplDollars: phl.monthlyFplDollars });
      assert.equal(grant.uesf_grant_limit_dollars, scenario.limit);
      assert.equal(grant.benefit_amount_dollars, Math.min(arrears, scenario.limit));
    }
  }

  for (const utilityCode of [1, 2]) {
    const recentAward = await prove('PHL_UESF', {
      ...phl,
      monthlyHouseholdIncomeDollars: utilityCode === 1 ? 1956 : 3912,
      utilityCode,
      hasTerminationNotice: true,
      serviceTerminated: false,
      utilityArrearsDollars: 300,
      grantInLast24Months: true,
    }, { ...PHL_PROGRAM_RULES.uesf, monthlyFplDollars: phl.monthlyFplDollars }, 3);
    assert.equal(recentAward.outcome_code, 3);
  }

  const taxFreeze = await prove(
    'PHL_TAX_FREEZE',
    {
      annualHouseholdIncomeDollars: 33500,
      age: 30,
      married: false,
      primaryResidence: true,
      ownerOccupied: true,
      noOtherPrimaryResidence: true,
      delinquentPropertyTaxes: true,
      currentAnnualPropertyTaxDollars: 1600,
      frozenAnnualPropertyTaxDollars: 1200,
    },
    PHL_PROGRAM_RULES.taxFreeze,
  );
  assert.equal(taxFreeze.benefit_amount_dollars, 400);
  assert.equal(taxFreeze.annual_income_limit_dollars, 33500);
  const taxFreezeMarried = await prove(
    'PHL_TAX_FREEZE',
    {
      annualHouseholdIncomeDollars: 41500,
      age: 82,
      married: true,
      primaryResidence: true,
      ownerOccupied: true,
      noOtherPrimaryResidence: true,
      currentAnnualPropertyTaxDollars: 1100,
      frozenAnnualPropertyTaxDollars: 1200,
    },
    PHL_PROGRAM_RULES.taxFreeze,
  );
  assert.equal(taxFreezeMarried.annual_income_limit_dollars, 41500);
  assert.equal(taxFreezeMarried.benefit_amount_dollars, 0);
  await prove(
    'PHL_TAX_FREEZE',
    {
      annualHouseholdIncomeDollars: 33501,
      age: 30,
      married: false,
      primaryResidence: true,
      ownerOccupied: true,
      noOtherPrimaryResidence: true,
      currentAnnualPropertyTaxDollars: 1600,
      frozenAnnualPropertyTaxDollars: 1200,
    },
    PHL_PROGRAM_RULES.taxFreeze,
    2,
  );
  await prove(
    'PHL_TAX_FREEZE',
    {
      annualHouseholdIncomeDollars: 41501,
      age: 82,
      married: true,
      primaryResidence: true,
      ownerOccupied: true,
      noOtherPrimaryResidence: true,
      currentAnnualPropertyTaxDollars: 1600,
      frozenAnnualPropertyTaxDollars: 1200,
    },
    PHL_PROGRAM_RULES.taxFreeze,
    2,
  );
  await prove(
    'PHL_TAX_FREEZE',
    {
      annualHouseholdIncomeDollars: 20000,
      age: 30,
      married: false,
      primaryResidence: false,
      ownerOccupied: true,
      noOtherPrimaryResidence: true,
      currentAnnualPropertyTaxDollars: 1600,
      frozenAnnualPropertyTaxDollars: 1200,
    },
    PHL_PROGRAM_RULES.taxFreeze,
    1,
  );
  await prove(
    'PHL_TAX_FREEZE',
    {
      annualHouseholdIncomeDollars: 20000,
      age: 30,
      married: false,
      primaryResidence: true,
      ownerOccupied: false,
      noOtherPrimaryResidence: true,
      currentAnnualPropertyTaxDollars: 1600,
      frozenAnnualPropertyTaxDollars: 1200,
    },
    PHL_PROGRAM_RULES.taxFreeze,
    1,
  );
  await prove(
    'PHL_TAX_FREEZE',
    {
      annualHouseholdIncomeDollars: 20000,
      age: 30,
      married: false,
      primaryResidence: true,
      ownerOccupied: true,
      noOtherPrimaryResidence: false,
      currentAnnualPropertyTaxDollars: 1600,
      frozenAnnualPropertyTaxDollars: 1200,
    },
    PHL_PROGRAM_RULES.taxFreeze,
    1,
  );
  const seniorFreeze = await prove(
    'PHL_SENIOR_FREEZE',
    {
      annualHouseholdIncomeDollars: 41500,
      age: 65,
      married: true,
      primaryResidence: true,
      ownerOccupied: true,
      delinquentPropertyTaxes: false,
      ownerOccupiedYears: 10,
      qualifyingSurvivingSpouse: false,
      previouslyEnrolled: false,
      currentAnnualPropertyTaxDollars: 1600,
      frozenAnnualPropertyTaxDollars: 1200,
    },
    PHL_PROGRAM_RULES.seniorFreeze,
  );
  assert.equal(seniorFreeze.benefit_amount_dollars, 400);
  await prove(
    'PHL_SENIOR_FREEZE',
    {
      annualHouseholdIncomeDollars: 41500,
      age: 50,
      married: true,
      primaryResidence: true,
      ownerOccupied: true,
      delinquentPropertyTaxes: false,
      ownerOccupiedYears: 10,
      qualifyingSurvivingSpouse: true,
      previouslyEnrolled: true,
      currentAnnualPropertyTaxDollars: 1600,
      frozenAnnualPropertyTaxDollars: 1200,
    },
    PHL_PROGRAM_RULES.seniorFreeze,
  );

  const wageRefundFacts = (overrides = {}) => ({
    taxYear: 2026,
    incomeEligibilityEvidenceTaxYear: 2026,
    taxPaymentDateKey: 20260215,
    taxPaymentDueDateKey: 20260315,
    petitionFiledDateKey: 20261201,
    isPhiladelphiaResident: true,
    philadelphiaWageTaxableWagesCents: 2_000_000,
    wageTaxPaidCents: 74_700,
    incomeEligibilityApproved: true,
    supportingDocumentsVerified: true,
    cityTaxCompliance: true,
    employerRefundFundsAvailable: true,
    revenueApprovedRefundableTaxCents: 50_000,
    ...overrides,
  });
  const wageRefund = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts(),
    PHL_PROGRAM_RULES.wageTaxRefund,
  );
  assert.equal(wageRefund.income_based_tax_due_cents, 30_000);
  assert.equal(wageRefund.statutory_refund_cents, 44_700);
  assert.equal(wageRefund.benefit_amount_cents, 44_700);
  assert.equal(wageRefund.refund_limitation_start_date_yyyymmdd, 20260315);
  assert.equal(wageRefund.refund_petition_deadline_yyyymmdd, 20290315);
  assert.equal(wageRefund.refund_petition_timely, 1);

  const finalTimelyDay = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({
      taxPaymentDateKey: 20230110,
      taxPaymentDueDateKey: 20230115,
      petitionFiledDateKey: 20260115,
    }),
    PHL_PROGRAM_RULES.wageTaxRefund,
  );
  assert.equal(finalTimelyDay.refund_petition_deadline_yyyymmdd, 20260115);
  assert.equal(finalTimelyDay.refund_petition_timely, 1);

  const oneDayLate = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({
      taxPaymentDateKey: 20230110,
      taxPaymentDueDateKey: 20230115,
      petitionFiledDateKey: 20260116,
    }),
    PHL_PROGRAM_RULES.wageTaxRefund,
    8,
  );
  assert.equal(oneDayLate.benefit_amount_cents, 0);

  const paymentAfterDueDate = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({
      taxPaymentDateKey: 20230201,
      taxPaymentDueDateKey: 20230115,
      petitionFiledDateKey: 20260201,
    }),
    PHL_PROGRAM_RULES.wageTaxRefund,
  );
  assert.equal(
    paymentAfterDueDate.refund_limitation_start_date_yyyymmdd,
    20230201,
  );
  assert.equal(paymentAfterDueDate.refund_petition_timely, 1);

  const leapDayAnniversary = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({
      taxPaymentDateKey: 20240229,
      taxPaymentDueDateKey: 20240228,
      petitionFiledDateKey: 20270228,
    }),
    PHL_PROGRAM_RULES.wageTaxRefund,
  );
  assert.equal(leapDayAnniversary.refund_petition_deadline_yyyymmdd, 20270228);
  assert.equal(leapDayAnniversary.refund_petition_timely, 1);

  const nonresidentRefund = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({
      isPhiladelphiaResident: false,
      wageTaxPaidCents: 68_500,
    }),
    PHL_PROGRAM_RULES.wageTaxRefund,
  );
  assert.equal(nonresidentRefund.income_based_tax_due_cents, 30_000);
  assert.equal(nonresidentRefund.benefit_amount_cents, 38_500);

  const remoteWorkRefund = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({
      isPhiladelphiaResident: false,
      philadelphiaWageTaxableWagesCents: 1_000_000,
      wageTaxPaidCents: 34_250,
      // The verified local wage base already excludes wages not taxable here.
      remoteWorkDays: 44,
    }),
    PHL_PROGRAM_RULES.wageTaxRefund,
  );
  assert.equal(remoteWorkRefund.income_based_tax_due_cents, 15_000);
  assert.equal(remoteWorkRefund.benefit_amount_cents, 19_250);

  const halfCent = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({
      philadelphiaWageTaxableWagesCents: 100,
      wageTaxPaidCents: 3,
      revenueApprovedRefundableTaxCents: 3,
    }),
    PHL_PROGRAM_RULES.wageTaxRefund,
  );
  assert.equal(halfCent.income_based_tax_due_cents, 2);
  assert.equal(halfCent.benefit_amount_cents, 1);

  const belowHalfCent = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({
      philadelphiaWageTaxableWagesCents: 99,
      wageTaxPaidCents: 2,
      revenueApprovedRefundableTaxCents: 2,
    }),
    PHL_PROGRAM_RULES.wageTaxRefund,
  );
  assert.equal(belowHalfCent.income_based_tax_due_cents, 1);
  assert.equal(belowHalfCent.benefit_amount_cents, 1);

  const refundCap = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({revenueApprovedRefundableTaxCents: 10_000}),
    PHL_PROGRAM_RULES.wageTaxRefund,
  );
  assert.equal(refundCap.benefit_amount_cents, 10_000);

  const noOverpayment = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({wageTaxPaidCents: 30_000}),
    PHL_PROGRAM_RULES.wageTaxRefund,
    1,
  );
  assert.equal(noOverpayment.benefit_amount_cents, 0);

  for (const facts of [
    wageRefundFacts({incomeEligibilityApproved: false}),
    wageRefundFacts({cityTaxCompliance: false}),
    wageRefundFacts({employerRefundFundsAvailable: false}),
  ]) {
    const denied = await prove(
      'PHL_WAGE_TAX_REFUND',
      facts,
      PHL_PROGRAM_RULES.wageTaxRefund,
      1,
    );
    assert.equal(denied.benefit_amount_cents, 0);
  }

  for (const [year, expectedCode, dates] of [
    [
      2020,
      8,
      {
        taxPaymentDateKey: 20210115,
        taxPaymentDueDateKey: 20210115,
        petitionFiledDateKey: 20261215,
      },
    ],
    [2027, 7, {}],
  ]) {
    const unsupportedYear = await prove(
      'PHL_WAGE_TAX_REFUND',
      wageRefundFacts({
        taxYear: year,
        incomeEligibilityEvidenceTaxYear: year,
        ...dates,
      }),
      PHL_PROGRAM_RULES.wageTaxRefund,
      expectedCode,
    );
    assert.equal(unsupportedYear.benefit_amount_cents, 0);
  }

  const mismatchedEvidenceYear = await prove(
    'PHL_WAGE_TAX_REFUND',
    wageRefundFacts({incomeEligibilityEvidenceTaxYear: 2025}),
    PHL_PROGRAM_RULES.wageTaxRefund,
    4,
  );
  assert.equal(mismatchedEvidenceYear.benefit_amount_cents, 0);

  const pace = await prove(
    'PA_PACE',
    {
      annualHouseholdIncomeDollars: 14500,
      age: 65,
      isPennsylvaniaResident: true,
      medicarePartDEnrolled: true,
      hasDisabilityOrSsd: false,
      married: false,
      prescriptionRetailCostCents: 1500,
      isBrandDrug: false,
    },
    PHL_PROGRAM_RULES.pace,
  );
  assert.equal(pace.pace_tier, 1);
  assert.equal(pace.prescription_copay_dollars, 6);
  assert.equal(pace.benefit_amount_cents, 900);
  const pacenet = await prove(
    'PA_PACE',
    {
      annualHouseholdIncomeDollars: 31500,
      age: 65,
      isPennsylvaniaResident: true,
      medicarePartDEnrolled: true,
      hasDisabilityOrSsd: false,
      married: true,
      prescriptionRetailCostCents: 5000,
      isBrandDrug: true,
    },
    PHL_PROGRAM_RULES.pace,
    1,
  );
  assert.equal(pacenet.pace_tier, 2);
  assert.equal(pacenet.prescription_copay_dollars, 15);
  assert.equal(pacenet.benefit_amount_cents, 3500);

  for (const programCode of [
    'PHL_BSRP',
    'PHL_LOOP',
    'PHL_TAP',
    'PHL_SPLASH',
    'PHL_WRAP',
    'PHL_UESF',
    'PHL_TAX_FREEZE',
    'PHL_SENIOR_FREEZE',
    'PHL_WAGE_TAX_REFUND',
    'PA_PACE',
  ]) {
    const program = PROGRAM_CATALOG.find(entry => entry.code === programCode);
    assert.equal(
      program?.ruleEngine,
      'z3_phl_program',
      `${programCode} must route to the dedicated Z3 model`,
    );
  }

  const outOfScopeCodes = {
    PHL_BSRP: 4,
    PHL_LOOP: 6,
    PHL_TAP: 4,
    PHL_SPLASH: 4,
    PHL_WRAP: 4,
    PHL_UESF: 5,
    PHL_TAX_FREEZE: 5,
    PHL_SENIOR_FREEZE: 5,
    PHL_WAGE_TAX_REFUND: 5,
    PA_PACE: 6,
  };
  for (const programCode of Object.keys(outOfScopeCodes)) {
    const program = PROGRAM_CATALOG.find(entry => entry.code === programCode);
    const rules =
      programCode === 'PHL_TAP' ||
      programCode === 'PHL_SPLASH' ||
      programCode === 'PHL_WRAP'
        ? {...PHL_PROGRAM_RULES.tap, monthlyFplDollars: phl.monthlyFplDollars}
        : programCode === 'PHL_UESF'
          ? {
              ...PHL_PROGRAM_RULES.uesf,
              monthlyFplDollars: phl.monthlyFplDollars,
            }
          : programCode === 'PHL_WAGE_TAX_REFUND'
            ? {
                ...PHL_PROGRAM_RULES.wageTaxRefund,
                monthlyFplDollars: phl.monthlyFplDollars,
              }
            : PHL_PROGRAM_RULES[
                {
                  PHL_BSRP: 'bsrp',
                  PHL_LOOP: 'loop',
                  PHL_TAX_FREEZE: 'taxFreeze',
                  PHL_SENIOR_FREEZE: 'seniorFreeze',
                  PA_PACE: 'pace',
                }[programCode]
              ];
    const result = await runZ3({
      kind: 'phl_program',
      facts: {
        jurisdictionCode: 'US-MD',
        agencyFactsVerified: true,
        conflictingOrStale: false,
        householdSize: 1,
        monthlyFplDollars: phl.monthlyFplDollars,
        ...phl,
      },
      rules: {
        ...rules,
        programCode,
        jurisdictionScope: program.jurisdictionScope,
      },
    });
    assert.equal(
      result.status,
      'sat',
      `${programCode} out-of-scope model must be satisfiable`,
    );
    assert.equal(
      result.uniqueness,
      'unsat',
      `${programCode} out-of-scope result must be unique`,
    );
    assert.equal(result.model.jurisdiction_matches, 0);
    assert.equal(result.model.outcome_code, outOfScopeCodes[programCode]);
  }
});

test('all state EITC schedules calculate boundary credits with unique Z3 results', async () => {
  async function prove(programCode, facts, expectedCreditCents) {
    const rules = STATE_EITC_RULES_2025[programCode];
    const program = PROGRAM_CATALOG.find(entry => entry.code === programCode);
    const result = await runZ3({
      kind: 'state_eitc',
      facts: {
        jurisdictionCode: program.jurisdictionScope,
        agencyFactsVerified: true,
        conflictingOrStale: false,
        marriedFilingJointly: false,
        ...facts,
      },
      rules: {
        ...rules,
        programCode,
        jurisdictionScope: program.jurisdictionScope,
      },
    });
    assert.equal(
      result.status,
      'sat',
      `${programCode} base model must be satisfiable`,
    );
    assert.equal(
      result.uniqueness,
      'unsat',
      `${programCode} must have one output`,
    );
    assert.equal(
      result.model.outcome_code,
      0,
      `${programCode} eligibility boundary`,
    );
    assert.equal(
      result.model.state_credit_cents,
      expectedCreditCents,
      `${programCode} calculated credit`,
    );
    return result.model;
  }

  const calEitc = await prove(
    'CA_CALEITC',
    {
      annualEarnedIncomeCents: 83600,
      annualAgiCents: 849000,
      qualifyingChildren: 0,
      stateTaxLiabilityCents: 0,
    },
    25498,
  );
  assert.equal(calEitc.annual_income_cap_cents, 3195000);
  await prove(
    'DC_EITC',
    {
      annualEarnedIncomeCents: 100000,
      annualAgiCents: 100000,
      federalEitcCents: 10000,
      federalEitcEligible: true,
      qualifyingChildren: 1,
      stateTaxLiabilityCents: 0,
    },
    7000,
  );
  await prove(
    'DC_EITC',
    {
      annualEarnedIncomeCents: 100000,
      annualAgiCents: 100000,
      federalEitcCents: 10000,
      federalEitcEligible: true,
      qualifyingChildren: 0,
      stateTaxLiabilityCents: 0,
    },
    10000,
  );
  await prove(
    'VA_EITC',
    {
      annualEarnedIncomeCents: 100000,
      annualAgiCents: 100000,
      federalEitcCents: 10000,
      federalEitcEligible: true,
      qualifyingChildren: 1,
      stateTaxLiabilityCents: 0,
    },
    1500,
  );
  await prove(
    'IN_EITC',
    {
      annualEarnedIncomeCents: 100000,
      annualAgiCents: 100000,
      federalEitcCents: 10000,
      federalEitcEligible: true,
      qualifyingChildren: 1,
      stateTaxLiabilityCents: 2000,
    },
    900,
  );
  await prove(
    'MI_EITC',
    {
      annualEarnedIncomeCents: 100000,
      annualAgiCents: 100000,
      federalEitcCents: 10000,
      federalEitcEligible: true,
      qualifyingChildren: 1,
      stateTaxLiabilityCents: 0,
    },
    3000,
  );
  await prove(
    'NM_EITC',
    {
      annualEarnedIncomeCents: 100000,
      annualAgiCents: 100000,
      federalEitcCents: 10000,
      federalEitcEligible: true,
      qualifyingChildren: 1,
      stateTaxLiabilityCents: 0,
    },
    2500,
  );
  await prove(
    'PA_EITC',
    {
      annualEarnedIncomeCents: 100000,
      annualAgiCents: 100000,
      federalEitcCents: 10000,
      federalEitcEligible: true,
      qualifyingChildren: 1,
      stateTaxLiabilityCents: 1000,
    },
    1000,
  );

  for (const programCode of [
    'CA_CALEITC',
    'DC_EITC',
    'VA_EITC',
    'IN_EITC',
    'MI_EITC',
    'NM_EITC',
    'PA_EITC',
  ]) {
    const program = PROGRAM_CATALOG.find(entry => entry.code === programCode);
    assert.equal(
      program?.ruleEngine,
      'z3_state_eitc',
      `${programCode} must route to the dedicated Z3 model`,
    );
    const result = await runZ3({
      kind: 'state_eitc',
      facts: {
        jurisdictionCode: 'US-MD',
        agencyFactsVerified: true,
        conflictingOrStale: false,
        annualEarnedIncomeCents: 100000,
        annualAgiCents: 100000,
        federalEitcCents: 10000,
        federalEitcEligible: true,
        marriedFilingJointly: false,
        qualifyingChildren: 1,
        stateTaxLiabilityCents: 5000,
      },
      rules: {
        ...STATE_EITC_RULES_2025[programCode],
        programCode,
        jurisdictionScope: program.jurisdictionScope,
      },
    });
    assert.equal(
      result.status,
      'sat',
      `${programCode} out-of-scope model must be satisfiable`,
    );
    assert.equal(
      result.uniqueness,
      'unsat',
      `${programCode} out-of-scope result must be unique`,
    );
    assert.equal(result.model.jurisdiction_matches, 0);
    assert.equal(result.model.outcome_code, 4);
  }
});

test('staff determinations load verified program facts and send Philadelphia and PA EITC checks to Z3', async () => {
  await call(
    'PUT',
    '/v1/staff/cases/C-PHL-BSRP/eligibility-profile',
    {
      jurisdictionCode: 'US-PA-PHL',
      householdSize: 1,
      monthlyEarnedIncome: 5000,
      applicantAge: 35,
    },
    adminCookie,
  );
  const bsrpFact = await call(
    'POST',
    '/v1/staff/cases/C-PHL-BSRP/agency-facts',
    {
      programCode: 'PHL_BSRP',
      factKind: 'income_verification',
      factCode: 'phl_bsrp_rule_facts',
      factValue: {
        annualGrossHouseholdIncomeDollars: 85900,
        isHomeowner: true,
        primaryResidence: true,
        noOtherResidentialProperty: true,
        propertyTaxesCurrent: true,
        waterBillCurrent: true,
        eligibleRepairEmergency: true,
        approvedRepairEstimateDollars: 4200,
      },
      sourceName: 'PHDC Basic Systems Repair Program eligibility record',
      verificationStatus: 'verified',
    },
    adminCookie,
  );
  assert.equal(bsrpFact.status, 201);
  const bsrp = await call(
    'POST',
    '/v1/staff/cases/C-PHL-BSRP/ex-parte-renewal',
    {
      programCode: 'PHL_BSRP',
    },
    adminCookie,
  );
  assert.equal(bsrp.status, 200);
  assert.equal(bsrp.body.determination.outcome, 'eligible');
  assert.equal(bsrp.body.determination.z3Proof.proofVerified, true);
  assert.equal(bsrp.body.determination.z3Proof.uniqueness, 'unsat');
  assert.equal(bsrp.body.determination.z3Proof.model.jurisdiction_matches, 1);
  assert.equal(
    bsrp.body.determination.z3Proof.model.benefit_amount_dollars,
    4200,
  );

  await call(
    'PUT',
    '/v1/staff/cases/C-PHL-WAGE-REFUND/eligibility-profile',
    {
      jurisdictionCode: 'US-PA-PHL',
      householdSize: 1,
      monthlyEarnedIncome: 0,
      applicantAge: 35,
    },
    adminCookie,
  );
  const wageRefundFact = await call(
    'POST',
    '/v1/staff/cases/C-PHL-WAGE-REFUND/agency-facts',
    {
      programCode: 'PHL_WAGE_TAX_REFUND',
      factKind: 'income_verification',
      factCode: 'phl_wage_tax_refund_rule_facts',
      factValue: {
        taxYear: 2026,
        incomeEligibilityEvidenceTaxYear: 2026,
        taxPaymentDate: '2026-02-15',
        taxPaymentDueDate: '2026-03-15',
        petitionFiledDate: '2026-12-01',
        isPhiladelphiaResident: true,
        philadelphiaWageTaxableWagesCents: 2_000_000,
        wageTaxPaidCents: 74_700,
        incomeEligibilityApproved: true,
        supportingDocumentsVerified: true,
        cityTaxCompliance: true,
        employerRefundFundsAvailable: true,
        revenueApprovedRefundableTaxCents: 50_000,
      },
      sourceName: 'Philadelphia Wage Tax refund and verified state tax-forgiveness records',
      verificationStatus: 'verified',
    },
    adminCookie,
  );
  assert.equal(wageRefundFact.status, 201);
  const wageRefund = await call(
    'POST',
    '/v1/staff/cases/C-PHL-WAGE-REFUND/ex-parte-renewal',
    {programCode: 'PHL_WAGE_TAX_REFUND'},
    adminCookie,
  );
  assert.equal(wageRefund.status, 200);
  assert.equal(wageRefund.body.determination.outcome, 'eligible');
  assert.equal(wageRefund.body.determination.z3Proof.proofVerified, true);
  assert.equal(wageRefund.body.determination.z3Proof.uniqueness, 'unsat');
  assert.equal(
    wageRefund.body.determination.z3Proof.model.income_based_tax_due_cents,
    30_000,
  );
  assert.equal(
    wageRefund.body.determination.z3Proof.model
      .refund_petition_deadline_yyyymmdd,
    20290315,
  );
  assert.equal(
    wageRefund.body.determination.z3Proof.model.benefit_amount_cents,
    44_700,
  );

  await call('PUT', '/v1/staff/cases/C-PHL-WAGE-MISSING/eligibility-profile', {
    jurisdictionCode: 'US-PA-PHL',
    householdSize: 1,
    monthlyEarnedIncome: 0,
    applicantAge: 35,
  }, adminCookie);
  await call('POST', '/v1/staff/cases/C-PHL-WAGE-MISSING/agency-facts', {
    programCode: 'PHL_WAGE_TAX_REFUND',
    factKind: 'income_verification',
    factCode: 'phl_wage_tax_refund_rule_facts',
    factValue: {
      taxYear: 2026,
      isPhiladelphiaResident: true,
      philadelphiaWageTaxableWagesCents: 2_000_000,
      wageTaxPaidCents: 74_700,
      incomeEligibilityApproved: true,
      supportingDocumentsVerified: true,
      cityTaxCompliance: true,
      employerRefundFundsAvailable: true,
      revenueApprovedRefundableTaxCents: 50_000,
    },
    sourceName: 'Incomplete Philadelphia Wage Tax refund evidence',
    verificationStatus: 'verified',
  }, adminCookie);
  const missingYearEvidence = await call(
    'POST',
    '/v1/staff/cases/C-PHL-WAGE-MISSING/ex-parte-renewal',
    {programCode: 'PHL_WAGE_TAX_REFUND'},
    adminCookie,
  );
  assert.equal(missingYearEvidence.status, 200);
  assert.equal(
    missingYearEvidence.body.determination.outcome,
    'additional_info_needed',
  );
  assert.equal(
    missingYearEvidence.body.determination.z3Proof.model.benefit_amount_cents,
    0,
  );

  await call(
    'PUT',
    '/v1/staff/cases/C-PHL-WAGE-2020/eligibility-profile',
    {
      jurisdictionCode: 'US-PA-PHL',
      householdSize: 1,
      monthlyEarnedIncome: 0,
      applicantAge: 35,
    },
    adminCookie,
  );
  await call(
    'POST',
    '/v1/staff/cases/C-PHL-WAGE-2020/agency-facts',
    {
      programCode: 'PHL_WAGE_TAX_REFUND',
      factKind: 'income_verification',
      factCode: 'phl_wage_tax_refund_rule_facts',
      factValue: {
        taxYear: 2020,
        incomeEligibilityEvidenceTaxYear: 2020,
        taxPaymentDate: '2021-01-15',
        taxPaymentDueDate: '2021-01-15',
        petitionFiledDate: '2026-12-15',
        isPhiladelphiaResident: true,
        philadelphiaWageTaxableWagesCents: 2_000_000,
        wageTaxPaidCents: 74_700,
        incomeEligibilityApproved: true,
        supportingDocumentsVerified: true,
        cityTaxCompliance: true,
        employerRefundFundsAvailable: true,
        revenueApprovedRefundableTaxCents: 50_000,
      },
      sourceName:
        'Philadelphia Wage Tax refund and verified state tax-forgiveness records',
      verificationStatus: 'verified',
    },
    adminCookie,
  );
  const unsupportedYear = await call(
    'POST',
    '/v1/staff/cases/C-PHL-WAGE-2020/ex-parte-renewal',
    {programCode: 'PHL_WAGE_TAX_REFUND'},
    adminCookie,
  );
  assert.equal(unsupportedYear.status, 200);
  assert.equal(unsupportedYear.body.determination.outcome, 'ineligible');
  assert.equal(
    unsupportedYear.body.determination.z3Proof.model.benefit_amount_cents,
    0,
  );

  await call(
    'PUT',
    '/v1/staff/cases/C-PHL-TAX-FREEZE/eligibility-profile',
    {
      jurisdictionCode: 'US-PA-PHL',
      householdSize: 1,
      monthlyEarnedIncome: 2000,
      applicantAge: 30,
    },
    adminCookie,
  );
  const incompleteTaxFreezeFact = await call(
    'POST',
    '/v1/staff/cases/C-PHL-TAX-FREEZE/agency-facts',
    {
      programCode: 'PHL_TAX_FREEZE',
      factKind: 'income_verification',
      factCode: 'phl_tax_freeze_rule_facts',
      factValue: {annualGrossHouseholdIncomeDollars: 33500},
      sourceName: 'Philadelphia Revenue tax account',
      verificationStatus: 'verified',
    },
    adminCookie,
  );
  assert.equal(incompleteTaxFreezeFact.status, 422);
  assert.ok(
    incompleteTaxFreezeFact.body.details.some(detail =>
      detail.includes('Married'),
    ),
  );
  const removedSeniorRuleFact = await call(
    'POST',
    '/v1/staff/cases/C-PHL-TAX-FREEZE/agency-facts',
    {
      programCode: 'PHL_TAX_FREEZE',
      factKind: 'income_verification',
      factCode: 'phl_tax_freeze_rule_facts',
      factValue: {
        annualGrossHouseholdIncomeDollars: 33500,
        married: false,
        primaryResidence: true,
        ownerOccupied: true,
        noOtherPrimaryResidence: true,
        delinquentPropertyTaxes: true,
        currentAnnualPropertyTaxDollars: 1600,
        frozenAnnualPropertyTaxDollars: 1200,
      },
      sourceName: 'Philadelphia Revenue tax account',
      verificationStatus: 'verified',
    },
    adminCookie,
  );
  assert.equal(removedSeniorRuleFact.status, 422);
  const taxFreezeFact = await call(
    'POST',
    '/v1/staff/cases/C-PHL-TAX-FREEZE/agency-facts',
    {
      programCode: 'PHL_TAX_FREEZE',
      factKind: 'income_verification',
      factCode: 'phl_tax_freeze_rule_facts',
      factValue: {
        annualGrossHouseholdIncomeDollars: 33500,
        married: false,
        primaryResidence: true,
        ownerOccupied: true,
        noOtherPrimaryResidence: true,
        currentAnnualPropertyTaxDollars: 1600,
        frozenAnnualPropertyTaxDollars: 1200,
      },
      sourceName:
        'Philadelphia Department of Revenue Low Income Tax Freeze record',
      verificationStatus: 'verified',
    },
    adminCookie,
  );
  assert.equal(taxFreezeFact.status, 201);
  const taxFreezeDetermination = await call(
    'POST',
    '/v1/staff/cases/C-PHL-TAX-FREEZE/ex-parte-renewal',
    {programCode: 'PHL_TAX_FREEZE'},
    adminCookie,
  );
  assert.equal(taxFreezeDetermination.status, 200);
  assert.equal(taxFreezeDetermination.body.determination.outcome, 'eligible');
  assert.equal(
    taxFreezeDetermination.body.determination.z3Proof.proofVerified,
    true,
  );
  const taxFreezeModel =
    taxFreezeDetermination.body.determination.z3Proof.model;
  assert.equal(taxFreezeModel.annual_income_limit_dollars, 33500);
  assert.equal(taxFreezeModel.benefit_amount_dollars, 400);
  const conflictingTaxFreezeFact = await call(
    'POST',
    '/v1/staff/cases/C-PHL-TAX-FREEZE/agency-facts',
    {
      programCode: 'PHL_TAX_FREEZE',
      factKind: 'income_verification',
      factCode: 'phl_tax_freeze_rule_facts',
      factValue: {
        annualGrossHouseholdIncomeDollars: 33501,
        married: false,
        primaryResidence: true,
        ownerOccupied: true,
        noOtherPrimaryResidence: true,
        currentAnnualPropertyTaxDollars: 1600,
        frozenAnnualPropertyTaxDollars: 1200,
      },
      sourceName: 'Updated Philadelphia Department of Revenue LITX record',
      verificationStatus: 'verified',
    },
    adminCookie,
  );
  assert.equal(conflictingTaxFreezeFact.status, 201);
  const conflictingTaxFreezeDetermination = await call(
    'POST',
    '/v1/staff/cases/C-PHL-TAX-FREEZE/ex-parte-renewal',
    {programCode: 'PHL_TAX_FREEZE'},
    adminCookie,
  );
  assert.equal(conflictingTaxFreezeDetermination.status, 200);
  assert.equal(
    conflictingTaxFreezeDetermination.body.determination.outcome,
    'additional_info_needed',
  );
  const conflictingModel =
    conflictingTaxFreezeDetermination.body.determination.z3Proof.model;
  assert.equal(conflictingModel.outcome_code, 4);
  assert.ok(
    conflictingTaxFreezeDetermination.body.determination.missingInformation.some(
      item =>
        item.item === 'phl_tax_freeze_rule_facts' &&
        item.reason === 'conflicting',
    ),
  );

  await call('PUT', '/v1/staff/cases/C-PA-EITC/eligibility-profile', {
    jurisdictionCode: 'US-PA',
    householdSize: 1,
    monthlyEarnedIncome: 800,
    applicantAge: 34,
  }, adminCookie);
  const taxFact = await call('POST', '/v1/staff/cases/C-PA-EITC/agency-facts', {
    programCode: 'PA_EITC',
    factKind: 'income_verification',
    factCode: 'state_eitc_tax_return',
    factValue: {
      taxYear: 2025,
      annualEarnedIncomeCents: 120000,
      annualAgiCents: 120000,
      qualifyingChildren: 1,
      federalEitcEligible: true,
      marriedFilingJointly: false,
      federalEitcCents: 10000,
      stateTaxLiabilityCents: 3000,
    },
    sourceName: 'Pennsylvania Department of Revenue tax return',
    verificationStatus: 'verified',
  }, adminCookie);
  assert.equal(taxFact.status, 201);
  const paEitc = await call(
    'POST',
    '/v1/staff/cases/C-PA-EITC/ex-parte-renewal',
    {
      programCode: 'PA_EITC',
    },
    adminCookie,
  );
  assert.equal(paEitc.status, 200);
  assert.equal(paEitc.body.determination.outcome, 'eligible');
  assert.equal(paEitc.body.determination.z3Proof.proofVerified, true);
  assert.equal(paEitc.body.determination.z3Proof.uniqueness, 'unsat');
  assert.equal(paEitc.body.determination.z3Proof.model.jurisdiction_matches, 1);
  assert.equal(
    paEitc.body.determination.z3Proof.model.state_credit_cents,
    1500,
  );
});
