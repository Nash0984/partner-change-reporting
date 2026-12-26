// Current federal and jurisdiction figures behind staff renewals, checked against the published tables.
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {
  findProgram,
  resolveJurisdictionPackage,
} from '../src/eligibility/program-catalog.js';
import {
  monthlyIncomeLimit,
  sharedFiguresOn,
} from '../src/eligibility/shared-rule-figures.js';
import {evaluateProgramWithZ3} from '../src/eligibility/program-evaluators.js';
import {closeZ3Pool, runZ3} from '../src/eligibility/z3-engine.js';

after(closeZ3Pool);

const figures = sharedFiguresOn('2026-12-25');
const annualPovertyGuideline = figures.poverty;
const limits = (percent, sizes, jurisdiction) =>
  sizes.map(size =>
    monthlyIncomeLimit(annualPovertyGuideline(size, jurisdiction), percent),
  );
const SIZES = [1, 2, 3, 4, 5, 6, 7, 8];

test('poverty guidelines match the 2026 HHS notice', () => {
  assert.deepEqual(
    [1, 2, 8, 9].map(size => annualPovertyGuideline(size)),
    [15960, 21640, 55720, 61400],
  );
  assert.equal(annualPovertyGuideline(4, 'US-AK'), 41250);
  assert.equal(annualPovertyGuideline(4, 'US-HI'), 37950);
  assert.equal(annualPovertyGuideline(4, 'US-PA-PHL'), 33000);
});

test('monthly limits match the published SNAP and Medicaid tables', () => {
  // USDA fiscal year 2027 net (100%) and gross (130%) standards come from the same guidelines.
  assert.deepEqual(
    limits(100, SIZES),
    SIZES.map(size => figures.snap('US').netMonthlyIncomeLimit[size]),
  );
  assert.deepEqual(
    limits(130, SIZES),
    SIZES.map(size => figures.snap('US').grossMonthlyIncomeLimit[size]),
  );
  // New York State's 2026 chart for 138%.
  assert.deepEqual(
    limits(138, SIZES),
    [1836, 2489, 3142, 3795, 4449, 5102, 5755, 6408],
  );
});

async function evaluate(programCode, jurisdictionCode, profile) {
  const {
    monthlyIncome = 0,
    effectiveDate = '2026-12-25',
    agencyFacts = [],
    ...facts
  } = profile;
  return evaluateProgramWithZ3({
    prog: findProgram(programCode),
    profile: {
      householdSize: 1,
      applicantAge: 30,
      monthlyEarnedIncome: monthlyIncome,
      monthlyUnearnedIncome: 0,
      countableResources: 0,
      dependentCareExpenses: 0,
      medicalExpenses: 0,
      shelterCosts: 0,
      ...facts,
    },
    relevantAgencyFacts: agencyFacts,
    adminExclusions: [],
    jurisdictionCode,
    jurisdictionPkg: resolveJurisdictionPackage(jurisdictionCode),
    jurisdictionMatches: true,
    effectiveMonthlyEarned: monthlyIncome,
    totalMonthlyIncome: monthlyIncome + (facts.monthlyUnearnedIncome ?? 0),
    effectiveDate,
    missingInformation: [],
    conflictingOrStale: false,
    solver: runZ3,
  });
}

test('the Medicaid disregard is counted once, for the right group', async () => {
  // The percentage each group ends up with: its own standard plus 5 points.
  const cases = [
    ['US-VA', {applicantAge: 30}, 138],
    ['US-MI', {applicantAge: 64}, 138],
    ['US-DC', {applicantAge: 30}, 138],
    ['US-DC', {applicantAge: 20}, 221],
    ['US-PA', {applicantAge: 0}, 220],
    ['US-PA', {applicantAge: 1}, 162],
    ['US-PA', {applicantAge: 5}, 162],
    ['US-PA', {applicantAge: 6}, 138],
    ['US-NM', {applicantAge: 18}, 245],
    ['US-NY', {isPregnant: true}, 223],
  ];
  for (const [jurisdiction, facts, percent] of cases) {
    // The answer counts one expected baby. Staff ask about twins before a denial.
    const limitFor = size =>
      monthlyIncomeLimit(annualPovertyGuideline(size), percent);
    const label = `${jurisdiction} ${JSON.stringify(facts)}`;
    const [within, over] = await Promise.all(
      (facts.isPregnant
        ? [limitFor(2), limitFor(3) + 1]
        : [limitFor(1), limitFor(1) + 1]
      ).map(monthlyIncome =>
        evaluate('MEDICAID', jurisdiction, {...facts, monthlyIncome}),
      ),
    );
    assert.equal(within.outcome, 'ex_parte_renewed', label);
    assert.equal(within.z3Result.model.effective_fpl_pct, percent, label);
    assert.equal(over.outcome, 'ineligible', label);
  }
  // Groups that do not use MAGI get no 5 points: 100% of poverty here, after $20 comes off.
  const older = await evaluate('MEDICAID', 'US-IN', {
    applicantAge: 70,
    monthlyUnearnedIncome: 1351,
  });
  assert.equal(older.outcome, 'ineligible');
});

test('CHIP gets the disregard once, and other programs get none', async () => {
  const chip = await evaluate('CHIP', 'US-PA', {
    applicantAge: 8,
    monthlyIncome: 3000,
  });
  assert.equal(chip.outcome, 'eligible');
  assert.match(chip.summary, /\(319% FPL/);
  const wic = await evaluate('WIC', 'US-PA', {
    applicantAge: 3,
    monthlyIncome: 2461,
  });
  assert.equal(wic.outcome, 'eligible');
  assert.match(wic.summary, /\$2461 limit .*\(185% FPL/);
});

test('asset limits for older or disabled adults are the 2026 ones', async () => {
  for (const [jurisdiction, limit] of [
    ['US-CA', 130_000],
    ['US-NY', 33_038],
    ['US-MI', 9_950],
  ]) {
    const facts = {applicantAge: 70, monthlyIncome: 500};
    const [within, over] = await Promise.all(
      [limit, limit + 1].map(countableResources =>
        evaluate('MEDICAID', jurisdiction, {...facts, countableResources}),
      ),
    );
    assert.equal(within.outcome, 'ex_parte_renewed', jurisdiction);
    assert.equal(over.outcome, 'ineligible', jurisdiction);
  }
});

test('Medicaid limits for older or disabled adults match MACPAC, KFF and agency charts', () => {
  // Percent of poverty, then resources for one person and for a couple, December 2026. New York's 138% is its medically
  // needy level (GIS 26 MA/05). Michigan's are from BEM 400.
  for (const [place, percent, one, couple] of [
    ['US-CA', 138, 130_000, 195_000],
    ['US-DC', 100, 4_000, 6_000],
    ['US-HI', 100, 2_000, 3_000],
    ['US-IN', 100, 2_000, 3_000],
    ['US-MI', 100, 9_950, 14_910],
    ['US-NY', 138, 33_038, 44_796],
    ['US-PA', 100, 2_000, 3_000],
    ['US-VA', 80, 2_000, 3_000],
  ]) {
    const group = figures.medicaidOlderOrDisabled(place);
    for (const people of [1, 2]) {
      assert.equal(
        group.incomeLimit(people),
        monthlyIncomeLimit(annualPovertyGuideline(people, place), percent),
        `${place} ${people}`,
      );
    }
    assert.deepEqual(
      [group.individualResources, group.coupleResources],
      [one, couple],
      place,
    );
  }
  for (const place of ['US', 'US-AK', 'US-GU', 'US-MD', 'US-NM', 'US-VI']) {
    assert.equal(figures.medicaidOlderOrDisabled(place), null, place);
  }
  // Michigan published new resource limits for 2027.
  assert.equal(
    sharedFiguresOn('2027-01-01').medicaidOlderOrDisabled('US-MI')
      .individualResources,
    10_320,
  );
});

test('SNAP benefits use fiscal year 2027 amounts', async () => {
  // $2,000 earned, 20% off, less the $217 standard deduction and $308 of shelter costs over half of what is left.
  const {z3Result} = await evaluate('SNAP', 'US-IN', {
    householdSize: 3,
    monthlyIncome: 2000,
    shelterCosts: 1000,
  });
  assert.equal(z3Result.model.net_income, 1075);
  assert.equal(z3Result.model.benefit, 808 - 323);
  const alone = await evaluate('SNAP', 'US-IN', {monthlyIncome: 0});
  assert.equal(alone.z3Result.model.benefit, 306);
});

const ssi = (facts, jurisdiction = 'US-TX') =>
  evaluate('SSI', jurisdiction, {applicantAge: 70, ...facts}).then(
    ({outcome, summary, z3Result}) => ({
      outcome,
      summary,
      payment: z3Result?.model?.federal_payment_cents,
    }),
  );

test('SSI uses the federal payment rate for the year, after its own exclusions', async () => {
  // Unearned income: $20 comes off. $1,014 leaves $994, the 2026 rate; $1,049 leaves $1,029, the 2027 rate. Income equal
  // to the rate leaves no payment, and SSA stops benefits there (20 CFR 416.1323).
  for (const [effectiveDate, limit] of [
    ['2026-12-31', 1014],
    ['2027-01-01', 1049],
  ]) {
    const [none, under, at] = await Promise.all(
      [0, limit - 1, limit].map(monthlyUnearnedIncome =>
        ssi({effectiveDate, monthlyUnearnedIncome}),
      ),
    );
    assert.equal(none.payment, (limit - 20) * 100);
    assert.equal(under.outcome, 'eligible', effectiveDate);
    assert.equal(under.payment, 100);
    assert.equal(at.outcome, 'ineligible', effectiveDate);
    assert.match(at.summary, /leaves no federal SSI payment/);
  }
  // Earnings only: $20 and $65 come off, then half. $2,073 leaves $994.
  const [underLimit, atLimit] = await Promise.all(
    [2072, 2073].map(monthlyIncome => ssi({monthlyIncome})),
  );
  assert.equal(underLimit.outcome, 'eligible');
  assert.equal(underLimit.payment, 50);
  assert.equal(atLimit.outcome, 'ineligible');
  // Both kinds: $300 less $20 is $280; $500 less $65, halved, is $217.50. The payment is $994 less $497.50.
  const both = await ssi({monthlyIncome: 500, monthlyUnearnedIncome: 300});
  assert.equal(both.payment, 49_650);
  // A small unearned amount leaves part of the $20 for earnings: $500 less $15 less $65, halved, is $210.
  const shared = await ssi({monthlyIncome: 500, monthlyUnearnedIncome: 5});
  assert.equal(shared.payment, 78_400);
  const later = await ssi({effectiveDate: '2028-01-01'});
  assert.equal(later.outcome, 'manual_review_required');
});

test('SSI over the federal rate goes to staff where a supplement may still be payable', async () => {
  // Pennsylvania adds $22.10 for one person: $1,016.10 in 2026.
  const outcomes = await Promise.all(
    [
      {monthlyUnearnedIncome: 1013},
      {monthlyUnearnedIncome: 1014},
      {monthlyUnearnedIncome: 1036},
      {monthlyUnearnedIncome: 1037},
      {monthlyUnearnedIncome: 1036, countableResources: 2000},
      {monthlyUnearnedIncome: 1036, countableResources: 2001},
    ].map(facts => ssi(facts, 'US-PA')),
  );
  assert.deepEqual(
    outcomes.map(({outcome}) => outcome),
    [
      'eligible',
      'additional_info_needed',
      'additional_info_needed',
      'ineligible',
      'additional_info_needed',
      'ineligible',
    ],
  );
  assert.match(outcomes[1].summary, /supplement is payable/);
});

test('SSI checks resources, category, household and place', async () => {
  const outcomes = await Promise.all([
    ssi({countableResources: 2000}),
    ssi({countableResources: 2001}),
    ssi({applicantAge: 40}),
    // Over the rate for one person: the answer depends on whose income it is.
    ssi({householdSize: 2, monthlyUnearnedIncome: 1200}),
    ssi({householdSize: 5, monthlyIncome: 4000}),
    ssi({
      householdSize: 3,
      applicantAge: 9,
      hasDisability: true,
      monthlyIncome: 5000,
    }),
    ssi({ssiRecipient: true, monthlyUnearnedIncome: 1200}),
    evaluate('SSI', 'US-GU', {applicantAge: 70}),
  ]);
  assert.deepEqual(
    outcomes.map(({outcome}) => outcome),
    [
      'eligible',
      'ineligible',
      'ineligible',
      'additional_info_needed',
      'additional_info_needed',
      'additional_info_needed',
      'eligible',
      'ineligible',
    ],
  );
});

test('SNAP income limits for Alaska and Hawaii match their own poverty guidelines', () => {
  for (const [jurisdiction, rules] of [
    ['US-AK', figures.snap('US-AK', 'Urban')],
    ['US-HI', figures.snap('US-HI')],
  ]) {
    assert.deepEqual(
      limits(100, SIZES, jurisdiction),
      SIZES.map(size => rules.netMonthlyIncomeLimit[size]),
    );
    assert.deepEqual(
      limits(130, SIZES, jurisdiction),
      SIZES.map(size => rules.grossMonthlyIncomeLimit[size]),
    );
  }
});

const alaskaArea = (alaskaSnapArea, id = 'F-1') => ({
  id,
  factCode: 'alaska_snap_area',
  factKind: 'residency_verification',
  verificationStatus: 'verified',
  reliable: true,
  factValue: {alaskaSnapArea},
});

test('each SNAP area pays its own amounts', async () => {
  // [place, area, most for 4 people with no income, for 18 people, least for 1 person]
  const cases = [
    ['US-PA', null, 1023, 3887, 25],
    ['US-HI', null, 1655, 6289, 40],
    ['US-GU', null, 1507, 5729, 36],
    ['US-VI', null, 1315, 4997, 32],
    ['US-AK', 'Urban', 1306, 4965, 31],
    ['US-AK', 'Rural 1', 1666, 6331, 40],
    ['US-AK', 'Rural 2', 2027, 7705, 49],
  ];
  for (const [place, area, four, eighteen, least] of cases) {
    const agencyFacts = area ? [alaskaArea(area)] : [];
    const results = await Promise.all([
      evaluate('SNAP', place, {agencyFacts, householdSize: 4}),
      evaluate('SNAP', place, {agencyFacts, householdSize: 18}),
      // Categorical eligibility skips the income limits, so high income leaves only the minimum benefit.
      evaluate('SNAP', place, {
        agencyFacts,
        categoricallyEligible: true,
        monthlyUnearnedIncome: 5000,
      }),
    ]);
    assert.deepEqual(
      results.map(({z3Result}) => z3Result.model.benefit),
      [four, eighteen, least],
      `${place} ${area}`,
    );
  }
});

test('an Alaska SNAP case waits until its area is on file', async () => {
  for (const agencyFacts of [
    [],
    [alaskaArea('Urban'), alaskaArea('Rural 2', 'F-2')],
  ]) {
    const waiting = await evaluate('SNAP', 'US-AK', {agencyFacts});
    assert.equal(waiting.outcome, 'additional_info_needed');
    assert.equal(waiting.z3Result, null);
  }
});

test('New York SNAP gross limits depend on the household', async () => {
  const unearned = {monthlyUnearnedIncome: 0};
  const cases = [
    // No earnings or dependent care costs: 130% of $15,960 a year is $1,729 a month.
    [amount => ({monthlyUnearnedIncome: amount}), 1729],
    // Earnings: 150% is $1,995.
    [amount => ({...unearned, monthlyIncome: amount}), 1995],
    // Dependent care costs: 200% is $2,660, with or without earnings.
    [
      amount => ({
        ...unearned,
        monthlyIncome: amount,
        dependentCareExpenses: 900,
      }),
      2660,
    ],
  ];
  for (const jurisdiction of ['US-NY', 'US-NY-NYC']) {
    for (const [facts, limit] of cases) {
      const shelterCosts = 1500;
      const [within, over] = await Promise.all(
        [limit, limit + 1].map(amount =>
          evaluate('SNAP', jurisdiction, {...facts(amount), shelterCosts}),
        ),
      );
      assert.equal(within.outcome, 'eligible', `${jurisdiction} ${limit}`);
      assert.match(over.summary, /gross income limit/);
    }
  }
});

test('Medicaid and CHIP go to staff where no figures are on file', async () => {
  for (const program of ['MEDICAID', 'CHIP']) {
    const {outcome} = await evaluate(program, 'US-AS', {
      applicantAge: 8,
      monthlyIncome: 500,
    });
    assert.equal(outcome, 'manual_review_required');
  }
});

test('Medicaid in Guam and the Virgin Islands uses their own poverty level', async () => {
  // Guam, one person: 138% of $1,156 a month is $1,595.28. The Virgin Islands: 138% of $980.83 is
  // $1,353.54. The national guideline would allow $1,836.
  const outcomes = await Promise.all(
    [
      ['US-GU', {monthlyIncome: 1595}],
      ['US-GU', {monthlyIncome: 1596}],
      ['US-VI', {monthlyIncome: 1353}],
      ['US-VI', {monthlyIncome: 1354}],
      ['US-VI', {monthlyIncome: 1000, householdSize: 19}],
    ].map(([place, facts]) => evaluate('MEDICAID', place, facts)),
  );
  assert.deepEqual(
    outcomes.map(({outcome}) => outcome),
    [
      'ex_parte_renewed',
      'ineligible',
      'ex_parte_renewed',
      'ineligible',
      'manual_review_required',
    ],
  );
  // No separate CHIP in either: a child within the limit is told to use Medicaid.
  const [within, over] = await Promise.all(
    [1595, 1596].map(monthlyIncome =>
      evaluate('CHIP', 'US-GU', {applicantAge: 8, monthlyIncome}),
    ),
  );
  assert.equal(within.outcome, 'manual_review_required');
  assert.match(within.summary, /run Medicaid instead/);
  assert.equal(over.outcome, 'ineligible');
});
