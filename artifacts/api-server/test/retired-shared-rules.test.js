// The shared rules retire a rule when no law or current figure backs it. A case that needs one goes to staff. It is never
// denied, and never left without an answer.
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {expeditedSnapService} from '../src/eligibility/expedited-snap.js';
import {
  findProgram,
  resolveJurisdictionPackage,
} from '../src/eligibility/program-catalog.js';
import {
  evaluateProgramWithZ3,
  philadelphiaRules,
} from '../src/eligibility/program-evaluators.js';
import {
  MissingSharedFigure,
  sharedFiguresOn,
} from '../src/eligibility/shared-rule-figures.js';
import pack from '../src/eligibility/shared-rules/release.json' with {type: 'json'};
import {closeZ3Pool, runZ3} from '../src/eligibility/z3-engine.js';

after(closeZ3Pool);

const DAY = '2026-12-25';
const records = new Map(pack.rules.map(({record}) => [record.id, record]));

// Runs a check while the shared rules treat one rule as retired.
async function whileRetired(id, check) {
  const {versions} = records.get(id);
  const before = versions.map(version => version.status);
  versions.forEach(version => {
    version.status = 'retired';
  });
  try {
    return await check();
  } finally {
    versions.forEach((version, index) => {
      version.status = before[index];
    });
  }
}

function decide(programCode, jurisdictionCode, facts) {
  const profile = {
    householdSize: 1,
    applicantAge: 30,
    monthlyEarnedIncome: 0,
    monthlyUnearnedIncome: 0,
    countableResources: 0,
    dependentCareExpenses: 0,
    medicalExpenses: 0,
    shelterCosts: 0,
    investmentIncomeAnnual: 0,
    qualifyingChildren: 0,
    ssnVerified: true,
    ...facts,
  };
  return evaluateProgramWithZ3({
    prog: findProgram(programCode),
    profile,
    relevantAgencyFacts: [],
    adminExclusions: [],
    jurisdictionCode,
    jurisdictionPkg: resolveJurisdictionPackage(jurisdictionCode),
    jurisdictionMatches: true,
    effectiveMonthlyEarned: profile.monthlyEarnedIncome,
    totalMonthlyIncome:
      profile.monthlyEarnedIncome + profile.monthlyUnearnedIncome,
    effectiveDate: DAY,
    missingInformation: [],
    conflictingOrStale: false,
    solver: runZ3,
  });
}

const parent = {householdSize: 2, hasMinorChild: true, qualifyingChildren: 1};
// Income far over every limit, so a figure that went missing without notice would show up as a denial.
const over = {monthlyEarnedIncome: 90_000};

for (const [program, place, facts] of [
  ['SNAP', 'US-PA', over],
  ['SNAP', 'US-NY', over],
  ['SNAP', 'US-HI', over],
  ['MEDICAID', 'US-DC', over],
  ['MEDICAID', 'US-IN', {applicantAge: 70, monthlyUnearnedIncome: 9000}],
  ['MEDICAID', 'US-NY', {applicantAge: 70, monthlyUnearnedIncome: 9000}],
  ['CHIP', 'US-PA', {...over, applicantAge: 8}],
  ['SSI', 'US-PA', {applicantAge: 70, monthlyUnearnedIncome: 9000}],
  ['WIC', 'US-PA', {...over, isPregnant: true}],
  ['NSLP', 'US-PA', {...over, ...parent}],
  ['LIHEAP', 'US-PA', over],
  ['LIFELINE', 'US-PA', over],
  ['EITC', 'US-PA', {...over, ...parent}],
  ['CTC', 'US-PA', {...over, ...parent}],
  ['VITA', 'US-PA', over],
  ['MEDICAID', 'US-GU', over],
  ['SNAP', 'US-NM', over],
  ['CHIP', 'US-VA', {...over, isPregnant: true}],
  ['CHIP', 'US-CA', {...over, isPregnant: true}],
  ['MEDICAID', 'US-CA', {...over, isPregnant: true}],
  [
    'PHL_BIRT_EXEMPT',
    'US-PA-PHL',
    {businessGrossReceiptsAnnual: 1, isPhiladelphiaBusiness: true},
  ],
]) {
  test(`${program} in ${place} goes to staff when a rule it reads is retired`, async () => {
    const {sharedRulesRead} = await decide(program, place, facts);
    assert.ok(sharedRulesRead.length > 0);
    for (const id of sharedRulesRead) {
      const {outcome, summary} = await whileRetired(id, () =>
        decide(program, place, facts),
      );
      assert.equal(outcome, 'manual_review_required', id);
      assert.match(summary, /staff need to review/, id);
    }
  });
}

test('a place or a program whose limits this portal does not carry goes to staff, at any household size', async () => {
  // Georgia, Rhode Island and Vermont waive the SNAP net income test only for one or two people, and Kansas sets cash
  // assistance by county group. This portal decides neither, whatever the income.
  for (const [program, place] of [
    ['SNAP', 'US-GA'],
    ['SNAP', 'US-RI'],
    ['SNAP', 'US-VT'],
    ['TANF', 'US-KS'],
    ['TANF', 'US-PA'],
  ])
    for (const facts of [
      {...parent, monthlyEarnedIncome: 500},
      {...parent, householdSize: 3, monthlyEarnedIncome: 2_500},
      {...parent, ...over},
    ]) {
      const {outcome, summary} = await decide(program, place, facts);
      assert.equal(outcome, 'manual_review_required', `${program} ${place}`);
      assert.match(summary, /staff need to/);
    }
});

test('Philadelphia programs have no limits when a rule is retired', async () => {
  for (const [program, id] of [
    ['PHL_LOOP', 'register.phl-loop-income-limit-cents.hh-size-4.phl'],
    ['PHL_LOOP', 'register.phl-loop-spike-1yr-bps.default.phl'],
    [
      'PHL_LOOP',
      'phl.longtime-owner-occupants-program.income-limit-enrolled-before-2023',
    ],
    ['PHL_BSRP', 'workbook.phl-bsrp-ami-80pct.4.annual-income-limit.phl'],
    ['PHL_TAP', 'phl.tiered-assistance-program.bill-share-of-income'],
    ['PHL_UESF', 'phl.utility-emergency-services-fund.largest-grant'],
    ['PHL_UESF', 'phl.utility-emergency-services-fund.months-between-grants'],
    ['PHL_UESF', 'fr-phl-uesf-income-175fpl'],
    ['PHL_UESF', 'fr-phl-uesf-shutoff-emergency'],
    ['PHL_SENIOR_FREEZE', 'fr-phl-tax-freeze-age'],
    ['PHL_SENIOR_FREEZE', 'fr-phl-tax-freeze-income'],
    ['PHL_CITY_ID', 'ontology.phl-city-id-residency'],
    [
      'PHL_BSRP',
      'phl.basic-systems-repair-program.income-limit-each-person-above-8',
    ],
    ['PHL_TAX_FREEZE', 'phl.low-income-tax-freeze.standards'],
    [
      'PHL_WAGE_TAX_REFUND',
      'register.phl-wage-tax-reduced-rate-bps.default.phl',
    ],
    ['PA_PACE', 'pa.pace-and-pacenet.standards'],
  ]) {
    await whileRetired(id, () =>
      assert.throws(
        () => philadelphiaRules(program, sharedFiguresOn(DAY)),
        MissingSharedFigure,
        id,
      ),
    );
  }
});

test('the 7 day SNAP check goes to staff when a rule it reads is retired', async () => {
  const household = {
    jurisdictionCode: 'US-PA',
    monthlyEarnedIncome: 1000,
    utilityBills: ['water', 'trash'],
    farmWork: 'no',
  };
  assert.deepEqual(expeditedSnapService(household, DAY), {});
  for (const [id, check] of [
    ['snap.exp.entitled', 'no_rule'],
    ['snap.exp.gross-income-max', 'no_rule'],
    ['snap.sua.lua-min-utilities', 'no_rule'],
    ['snap.standard-utility-allowance', 'utility_allowance'],
    ['snap.standard-utility-allowance.published', 'utility_allowance'],
    ['snap.state.sua.pa', 'utility_allowance'],
  ]) {
    assert.deepEqual(
      await whileRetired(id, () => expeditedSnapService(household, DAY)),
      {expeditedServiceCheck: [check]},
      id,
    );
  }
});

test('no rule this portal reads is retired in the release it carries', () => {
  for (const [id, {versions}] of records) {
    assert.ok(
      versions.some(version => version.status === 'active'),
      id,
    );
  }
});
