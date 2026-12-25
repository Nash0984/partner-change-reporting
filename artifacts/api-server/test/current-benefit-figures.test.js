// Current federal and jurisdiction figures behind staff renewals, checked against the published tables.
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {
  JURISDICTION_PACKAGES,
  SNAP_RULES_FY2027,
  annualPovertyGuideline,
  findProgram,
  monthlyIncomeLimit,
} from '../src/eligibility/program-catalog.js';
import {evaluateProgramWithZ3} from '../src/eligibility/program-evaluators.js';
import {closeZ3Pool, runZ3} from '../src/eligibility/z3-engine.js';

after(closeZ3Pool);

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
  assert.equal(annualPovertyGuideline(4, 'HI'), 37950);
  assert.equal(annualPovertyGuideline(4, 'US-PA-PHL'), 33000);
});

test('monthly limits match the published SNAP and Medicaid tables', () => {
  // USDA fiscal year 2027 net (100%) and gross (130%) standards come from the same guidelines.
  assert.deepEqual(
    limits(100, SIZES),
    SIZES.map(size => SNAP_RULES_FY2027.netMonthlyIncomeLimit[size]),
  );
  assert.deepEqual(
    limits(130, SIZES),
    SIZES.map(size => SNAP_RULES_FY2027.grossMonthlyIncomeLimit[size]),
  );
  // New York State's 2026 chart for 138%.
  assert.deepEqual(
    limits(138, SIZES),
    [1836, 2489, 3142, 3795, 4449, 5102, 5755, 6408],
  );
});

async function evaluate(programCode, jurisdictionCode, profile) {
  const {monthlyIncome, ...facts} = profile;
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
    relevantAgencyFacts: [],
    adminExclusions: [],
    jurisdictionCode,
    jurisdictionPkg: JURISDICTION_PACKAGES[jurisdictionCode],
    jurisdictionMatches: true,
    effectiveMonthlyEarned: monthlyIncome,
    totalMonthlyIncome: monthlyIncome,
    annualFplDollars: annualPovertyGuideline(
      facts.householdSize ?? 1,
      jurisdictionCode,
    ),
    missingInformation: [],
    conflictingOrStale: false,
    solver: runZ3,
  });
}

test('the Medicaid disregard is counted once, for the right group', async () => {
  // The percentage each group ends up with: its own standard plus 5 points.
  const cases = [
    ['US', {applicantAge: 30}, 138],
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
    const limit = monthlyIncomeLimit(annualPovertyGuideline(1), percent);
    const label = `${jurisdiction} ${JSON.stringify(facts)}`;
    const [within, over] = await Promise.all(
      [limit, limit + 1].map(monthlyIncome =>
        evaluate('MEDICAID', jurisdiction, {...facts, monthlyIncome}),
      ),
    );
    assert.equal(within.outcome, 'ex_parte_renewed', label);
    assert.equal(within.z3Result.model.effective_fpl_pct, percent, label);
    assert.equal(over.outcome, 'ineligible', label);
  }
  // Groups that do not use MAGI get no disregard: 100% of poverty here.
  const older = await evaluate('MEDICAID', 'US-PA', {
    applicantAge: 70,
    monthlyIncome: 1331,
  });
  assert.equal(older.outcome, 'ineligible');
});

test('CHIP gets the disregard once, and other programs get none', async () => {
  const chip = await evaluate('CHIP', 'US-PA', {
    applicantAge: 8,
    monthlyIncome: 1000,
  });
  assert.match(chip.summary, /\(319% FPL/);
  const wic = await evaluate('WIC', 'US-PA', {monthlyIncome: 2461});
  assert.equal(wic.outcome, 'eligible');
  assert.match(wic.summary, /\$2461 \(185% FPL/);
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
  const ssi = await evaluate('SSI', 'US-CA', {
    applicantAge: 70,
    monthlyIncome: 500,
    countableResources: 2001,
  });
  assert.equal(ssi.outcome, 'ineligible');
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
