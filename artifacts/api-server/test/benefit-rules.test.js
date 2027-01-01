// Benefit rules that were wrong before December 25, 2026, each checked on both sides of its limit.
import {after, test} from 'node:test';
import assert from 'node:assert/strict';
import {highestPregnancyPercent} from '../src/eligibility/income-programs.js';
import {
  findProgram,
  resolveJurisdictionPackage,
} from '../src/eligibility/program-catalog.js';
import {
  detectVerifiedFactConflicts,
  evaluateProgramWithZ3,
} from '../src/eligibility/program-evaluators.js';
import {closeZ3Pool, runZ3} from '../src/eligibility/z3-engine.js';

after(closeZ3Pool);

async function decide(programCode, jurisdictionCode, facts = {}) {
  const {
    earned = 0,
    unearned = 0,
    effectiveDate = '2026-12-25',
    agencyFacts = [],
    solver = runZ3,
    ...profile
  } = facts;
  return evaluateProgramWithZ3({
    prog: findProgram(programCode),
    profile: {
      householdSize: 1,
      applicantAge: 30,
      monthlyEarnedIncome: earned,
      monthlyUnearnedIncome: unearned,
      countableResources: 0,
      dependentCareExpenses: 0,
      medicalExpenses: 0,
      shelterCosts: 0,
      investmentIncomeAnnual: 0,
      qualifyingChildren: 0,
      ssnVerified: true,
      ...profile,
    },
    relevantAgencyFacts: agencyFacts,
    adminExclusions: [],
    jurisdictionCode,
    jurisdictionPkg: resolveJurisdictionPackage(jurisdictionCode),
    jurisdictionMatches: [
      jurisdictionCode,
      jurisdictionCode.replace(/-[^-]+$/, ''),
    ].includes(findProgram(programCode).jurisdictionScope || jurisdictionCode),
    effectiveMonthlyEarned: earned,
    totalMonthlyIncome: Math.round(earned + unearned),
    effectiveDate,
    missingInformation: [],
    conflictingOrStale: false,
    solver,
  });
}

// [facts, outcome] pairs for one program and place.
async function check(programCode, jurisdictionCode, cases) {
  const results = await Promise.all(
    cases.map(([facts]) => decide(programCode, jurisdictionCode, facts)),
  );
  cases.forEach(([facts, outcome], index) =>
    assert.equal(
      results[index].outcome,
      outcome,
      `${programCode} ${jurisdictionCode} ${JSON.stringify(facts)}: ${results[index].summary}`,
    ),
  );
  return results;
}

const RENEWED = 'ex_parte_renewed';
const NO = 'ineligible';
const YES = 'eligible';
const ASK = 'additional_info_needed';
const REVIEW = 'manual_review_required';

test('Medicaid for older or disabled adults takes off $20, then $65 and half of earnings', async () => {
  const older = {applicantAge: 70};
  // 100% of poverty is $1,330 a month for one person, 138% is $1,836 and 80% is $1,064.
  // Only Indiana has no medically needy group, so only there does being over the limit settle it.
  for (const [place, limit, over] of [
    ['US-PA', 1330, ASK],
    ['US-PA-PHL', 1330, ASK],
    ['US-DC', 1330, ASK],
    ['US-IN', 1330, NO],
    ['US-MI', 1330, ASK],
    ['US-CA', 1836, ASK],
    ['US-NY', 1836, ASK],
    ['US-VA', 1064, ASK],
    // Hawaii has its own guideline: $18,360 a year.
    ['US-HI', 1530, ASK],
  ]) {
    await check('MEDICAID', place, [
      [{...older, unearned: limit + 20}, RENEWED],
      [{...older, unearned: limit + 21}, over],
      [{...older, earned: limit * 2 + 85}, RENEWED],
      [{...older, earned: limit * 2 + 86}, over],
    ]);
  }
});

test('medical bills can bring an older or disabled person under a Medicaid limit, so staff check first', async () => {
  // Pennsylvania: $2,000 in resources, or $2,400 in its medically needy group.
  const older = {applicantAge: 70};
  const [income] = await check('MEDICAID', 'US-PA', [
    [{...older, unearned: 5000, countableResources: 2400}, ASK],
    [{...older, unearned: 5000, countableResources: 2401}, NO],
    [{...older, unearned: 500, countableResources: 2000}, RENEWED],
    [{...older, unearned: 500, countableResources: 2001}, ASK],
    [{...older, unearned: 500, countableResources: 2401}, NO],
  ]);
  assert.match(income.summary, /medically needy group/);
  await check('MEDICAID', 'US-IN', [
    [{...older, unearned: 500, countableResources: 2001}, NO],
  ]);
});

test('Medicaid for older or disabled adults asks whose income it is in a larger household', async () => {
  const older = {applicantAge: 70, householdSize: 4};
  await check('MEDICAID', 'US-PA', [
    [{...older, unearned: 1350}, RENEWED],
    [{...older, unearned: 1351}, ASK],
    [{...older, earned: 6000}, ASK],
    [{...older, unearned: 500, countableResources: 2000}, RENEWED],
    [{...older, unearned: 500, countableResources: 2001}, ASK],
  ]);
});

test('places with no such Medicaid group go to staff, except people on SSI', async () => {
  for (const place of ['US-MD', 'US-NM', 'US-AK', 'US-GU']) {
    await check('MEDICAID', place, [
      [{applicantAge: 70, unearned: 500}, REVIEW],
      [{applicantAge: 70, ssiRecipient: true}, RENEWED],
    ]);
  }
});

test('a pregnant minor gets the higher of the two Medicaid limits', async () => {
  // The expected baby makes a family of two. Michigan covers pregnancy to 200% ($3,607) and ages 6 to 18 to 217%
  // ($3,914). Twins make it three: $4,554 and $4,941.
  const minor = {applicantAge: 17, isPregnant: true};
  await check('MEDICAID', 'US-MI', [
    [{...minor, unearned: 3914}, RENEWED],
    [{...minor, unearned: 3915}, ASK],
    [{...minor, unearned: 4942}, NO],
    [{...minor, applicantAge: 30, unearned: 3607}, RENEWED],
    [{...minor, applicantAge: 30, unearned: 3608}, ASK],
    [{...minor, applicantAge: 30, unearned: 4554}, ASK],
    [{...minor, applicantAge: 30, unearned: 4555}, NO],
    [{medicaidCategory: 'pregnant', unearned: 3607}, RENEWED],
  ]);
});

test('MAGI Medicaid says the limit it used', async () => {
  const [, over] = await check('MEDICAID', 'US-PA', [
    [{earned: 1836}, RENEWED],
    [{earned: 1837}, NO],
  ]);
  assert.match(over.summary, /\(\$1836 including 5% disregard\)/);
});

test('SNAP has no net income test for a household under a broad-based gross limit', async () => {
  // One person: 200% of poverty is $2,660 gross; the net limit is $1,330.
  await check('SNAP', 'US-PA', [
    [{unearned: 2660}, YES],
    [{unearned: 2661}, NO],
    [{unearned: 2660, countableResources: 90_000}, YES],
  ]);
  // Indiana has no broad-based eligibility, so the net income and resource tests stay.
  await check('SNAP', 'US-IN', [
    [{unearned: 1547}, YES],
    [{unearned: 1548}, NO],
    [{unearned: 1000, countableResources: 3000}, YES],
    [{unearned: 1000, countableResources: 3001}, NO],
  ]);
});

test('SNAP keeps the net income and resource tests for an older member over the broad-based limit', async () => {
  const older = {applicantAge: 65, medicalExpenses: 2035};
  // $3,000 gross is over 200%. Less $217 and $2,000 of medical costs, $783 is left.
  await check('SNAP', 'US-PA', [
    [{...older, unearned: 3000, countableResources: 4750}, YES],
    [{...older, unearned: 3000, countableResources: 4751}, NO],
    [{applicantAge: 65, unearned: 3000}, NO],
    [{applicantAge: 65, unearned: 2660, countableResources: 9000}, YES],
  ]);
});

test('SNAP uses the broad-based limit in effect on the day of the case', async () => {
  await check('SNAP', 'US-DC', [
    [{unearned: 2660, effectiveDate: '2026-10-01'}, YES],
    [{unearned: 2661, effectiveDate: '2026-10-01'}, NO],
    [{unearned: 2660, effectiveDate: '2027-09-30'}, YES],
    [{unearned: 2661, effectiveDate: '2027-09-30'}, NO],
    [{unearned: 2660, effectiveDate: '2027-10-01'}, REVIEW],
  ]);
  // The Virgin Islands went from 175% ($2,328) to 200% ($2,660) on November 12, 2026.
  await check('SNAP', 'US-VI', [
    [{unearned: 2328, effectiveDate: '2026-11-11'}, YES],
    [{unearned: 2329, effectiveDate: '2026-11-11'}, NO],
    [{unearned: 2660, effectiveDate: '2026-11-12'}, YES],
    [{unearned: 2661, effectiveDate: '2026-11-12'}, NO],
  ]);
});

test('SNAP keeps its poverty guideline through September', async () => {
  await check('SNAP', 'US-PA', [
    [{unearned: 2660, effectiveDate: '2027-09-30'}, YES],
    [{unearned: 2661, effectiveDate: '2027-09-30'}, NO],
    [{unearned: 2660, effectiveDate: '2027-10-01'}, REVIEW],
  ]);
});

test('an Alaska area the rules do not know counts as missing', async () => {
  const area = alaskaSnapArea => ({
    agencyFacts: [
      {
        id: 'F-1',
        factCode: 'alaska_snap_area',
        verificationStatus: 'verified',
        reliable: true,
        factValue: {alaskaSnapArea},
      },
    ],
  });
  await check('SNAP', 'US-AK', [
    [area('Urban'), YES],
    [area('urban'), ASK],
  ]);
});

test('SSI is not paid in four territories', async () => {
  for (const place of ['US-GU', 'US-VI', 'US-PR', 'US-AS']) {
    await check('SSI', place, [[{applicantAge: 70}, NO]]);
  }
});

test('one SSI recipient does not make a larger SNAP household categorically eligible', async () => {
  await check('SNAP', 'US-IN', [
    [{ssiRecipient: true, unearned: 994, countableResources: 9000}, YES],
    [
      {
        ssiRecipient: true,
        householdSize: 2,
        unearned: 994,
        countableResources: 9000,
      },
      NO,
    ],
  ]);
});

test('New York SNAP has no net income or resource test under its gross limits', async () => {
  // OTDA SNAP Source Book, section 5: 130% for a household with no earnings, care costs or older or disabled member.
  await check('SNAP', 'US-NY', [
    [{unearned: 1547}, YES],
    [{unearned: 1729, countableResources: 9000}, YES],
    [{unearned: 1730}, NO],
    [{applicantAge: 70, unearned: 2660}, YES],
    [{applicantAge: 70, unearned: 2661}, NO],
  ]);
});

test('New Mexico SNAP income has to be under the limit, and income exactly at it does not pass', async () => {
  // 8.139.420.8(A)(2) NMAC: "less than two hundred percent". Care costs keep net income low, so only the gross limit counts.
  const care = {dependentCareExpenses: 2000};
  const [, at] = await check('SNAP', 'US-NM', [
    [{...care, unearned: 2659}, YES],
    [{...care, unearned: 2660}, NO],
    [{...care, unearned: 2661}, NO],
    [{...care, householdSize: 2, unearned: 3607}, YES],
    [{...care, householdSize: 2, unearned: 3608}, NO],
    [{...care, unearned: 2660, categoricallyEligible: true}, YES],
  ]);
  assert.match(at.summary, /has to be under the US-NM .* of \$2660/);
  // At the limit an older member's household has the regular net income and resource tests instead.
  const older = {applicantAge: 70, medicalExpenses: 2035};
  await check('SNAP', 'US-NM', [
    [{...older, unearned: 2659, countableResources: 4751}, YES],
    [{...older, unearned: 2660, countableResources: 4750}, YES],
    [{...older, unearned: 2660, countableResources: 4751}, NO],
  ]);
});

test("SNAP gross limits are the ones on each agency's own chart", async () => {
  // Pennsylvania and Virginia double a rounded month ($1,804 for two people). Maryland and New York round down where
  // that is nearer. Care costs keep net income low, so only the gross limit counts.
  for (const [place, size, limit] of [
    ['US-PA', 2, 3608],
    ['US-VA', 5, 6448],
    ['US-MD', 3, 4553],
    ['US-NY', 3, 4553],
    ['US-PA', 10, 9288 + 2 * 948],
  ]) {
    const facts = {householdSize: size, dependentCareExpenses: 9000};
    await check('SNAP', place, [
      [{...facts, unearned: limit - 1}, YES],
      [{...facts, unearned: limit}, YES],
      [{...facts, unearned: limit + 1}, NO],
    ]);
  }
});

test('SSI pays nothing when countable income is exactly the rate', async () => {
  // 20 CFR 416.1323(a). In 2026 the rate is $994, and the first $20 of income does not count. From January 1, 2027 it is
  // $1,029.
  const older = {applicantAge: 70};
  const next = {...older, effectiveDate: '2027-01-01'};
  const [under, at] = await check('SSI', 'US-IN', [
    [{...older, unearned: 1013}, YES],
    [{...older, unearned: 1014}, NO],
    [{...older, unearned: 1015}, NO],
    [{...next, unearned: 1048}, YES],
    [{...next, unearned: 1049}, NO],
    [{...next, unearned: 1050}, NO],
  ]);
  assert.match(under.summary, /Estimated federal payment \$1\b/);
  assert.match(at.summary, /leaves no federal SSI payment/);
});

test('New Mexico SNAP keeps the net income test under its 200% gross limit', async () => {
  // 8.139.520 NMAC. One person, unearned income: $1,330 net is the limit, after the $217 standard deduction.
  const [, over] = await check('SNAP', 'US-NM', [
    [{unearned: 1547, countableResources: 9000}, YES],
    [{unearned: 1548}, NO],
    [{applicantAge: 70, unearned: 1548}, NO],
    [{unearned: 1548, categoricallyEligible: true}, YES],
  ]);
  assert.match(over.summary, /net income limit/);
  await check('SNAP', 'US-PA', [[{unearned: 1548}, YES]]);
});

test('a case outside the dates of the shared rules goes to staff', async () => {
  for (const [program, effectiveDate] of [
    ['SNAP', '2028-06-01'],
    ['MEDICAID', '2028-06-01'],
    ['LIFELINE', '2028-06-01'],
    ['SSI', '2028-06-01'],
  ]) {
    const result = await decide(program, 'US-PA', {
      effectiveDate,
      applicantAge: program === 'SSI' ? 70 : 30,
    });
    assert.equal(result.outcome, REVIEW, program);
    assert.equal(result.z3Result, null, program);
  }
});

test('being over an income limit asks about the other ways in', async () => {
  const child = {householdSize: 2, hasMinorChild: true};
  // Two people: 185% of poverty is $3,337 a month, 130% is $2,345, 135% is $2,435, 110% is $1,984.
  await check('SEBT', 'US-PA', [
    [{...child, earned: 3337}, YES],
    [{...child, earned: 3338}, ASK],
    [{earned: 100}, NO],
  ]);
  const [free, reduced] = await check('NSLP', 'US-PA', [
    [{...child, earned: 2345}, YES],
    [{...child, earned: 2346}, YES],
    [{...child, earned: 3338}, ASK],
    [{earned: 100}, NO],
  ]);
  assert.match(free.summary, /Meals are free/);
  assert.match(reduced.summary, /reduced price/);
  await check('LIFELINE', 'US-PA', [
    [{householdSize: 2, earned: 2435}, YES],
    [{householdSize: 2, earned: 2436}, ASK],
    [{ssiRecipient: true, earned: 9000}, YES],
  ]);
  await check('LIHEAP', 'US-PA', [
    [{householdSize: 2, earned: 1984}, YES],
    [{householdSize: 2, earned: 1985}, REVIEW],
  ]);
});

test('WIC needs someone it covers, and accepts Medicaid, SNAP or TANF over its limit', async () => {
  await check('WIC', 'US-PA', [
    // 7 CFR 246.7(d)(2)(vii): the expected baby makes a family of two, $3,337.
    [{isPregnant: true, earned: 3337}, YES],
    [{isPregnant: true, earned: 3338}, ASK],
    [{applicantAge: 4, earned: 2461}, YES],
    [{applicantAge: 5, earned: 0}, ASK],
    [{earned: 0}, ASK],
  ]);
});

test('programs with no national income limit go to staff', async () => {
  const child = {householdSize: 2, hasMinorChild: true};
  await check('TANF', 'US-PA', [
    [{...child}, REVIEW],
    [{isPregnant: true}, REVIEW],
    [{}, NO],
  ]);
  await check('CCDF', 'US-PA', [
    [{...child}, REVIEW],
    [{}, NO],
  ]);
  await check('SECTION8', 'US-PA', [[{}, REVIEW]]);
});

test('CHIP is for a child under 19 whose income is over children’s Medicaid', async () => {
  // Pennsylvania, one person: Medicaid to 138% ($1,836) from age 6, CHIP to 319% ($4,243).
  await check('CHIP', 'US-PA', [
    [{applicantAge: 8, unearned: 1836}, REVIEW],
    [{applicantAge: 8, unearned: 1837}, YES],
    [{applicantAge: 18, unearned: 4243}, YES],
    [{applicantAge: 18, unearned: 4244}, NO],
    [{applicantAge: 19}, NO],
    [{applicantAge: 30, hasMinorChild: true}, ASK],
  ]);
  // California covers children to 266% ($3,538) in Medicaid. Its CHIP goes to 322% ($4,283) for some children only (CMS
  // eligibility levels, note 6), so staff check the two facts the case does not hold.
  for (const applicantAge of [1, 2, 18]) {
    const [, some] = await check('CHIP', 'US-CA', [
      [{applicantAge, unearned: 3538}, REVIEW],
      [{applicantAge, unearned: 3539}, ASK],
      [{applicantAge, unearned: 4283}, ASK],
      [{applicantAge, unearned: 4284}, NO],
    ]);
    assert.match(some.summary, /San Francisco, San Mateo or Santa Clara/);
  }
  // New Mexico, all in Medicaid: 305% ($4,057) before age 6 and 245% ($3,259) from age 6.
  await check('CHIP', 'US-NM', [
    [{applicantAge: 5, unearned: 4057}, REVIEW],
    [{applicantAge: 5, unearned: 4058}, NO],
    [{applicantAge: 6, unearned: 3259}, REVIEW],
    [{applicantAge: 6, unearned: 3260}, NO],
  ]);
});

test('recorded California facts settle CHIP', async () => {
  const facts = (applicantAge, unearned, californiaCounty, mother = false) => ({
    applicantAge,
    unearned,
    agencyFacts: [
      {
        id: 'F-1',
        factCode: 'california_chip_coverage',
        verificationStatus: 'verified',
        reliable: true,
        factValue: {
          californiaCounty,
          motherHadMediCalAccessProgram: mother,
        },
      },
    ],
  });
  for (const county of ['San Francisco', 'San Mateo', 'Santa Clara']) {
    await check('CHIP', 'US-CA', [
      [facts(18, 3538, county), REVIEW],
      [facts(18, 3539, county), YES],
      [facts(18, 4283, county), YES],
      [facts(18, 4284, county), NO],
    ]);
  }
  await check('CHIP', 'US-CA', [
    [facts(18, 3538, 'Another county'), REVIEW],
    [facts(18, 3539, 'Another county'), NO],
    // The mother's coverage counts before age 2 only.
    [facts(1, 4283, 'Another county', true), YES],
    [facts(1, 4284, 'Another county', true), NO],
    [facts(1, 3539, 'Another county'), NO],
    [facts(2, 3539, 'Another county', true), NO],
  ]);
});

test('CHIP covers pregnancy where the jurisdiction has it', async () => {
  // Virginia, one person and an expected baby: Medicaid to 148% ($2,669), CHIP to 205% ($3,697, or $4,668 for twins).
  const [, first] = await check('CHIP', 'US-VA', [
    [{isPregnant: true, unearned: 2669}, REVIEW],
    [{isPregnant: true, unearned: 2670}, YES],
    [{isPregnant: true, unearned: 3697}, YES],
    [{isPregnant: true, unearned: 3698}, ASK],
    [{isPregnant: true, unearned: 4668}, ASK],
    [{isPregnant: true, unearned: 4669}, NO],
    [{unearned: 1970}, NO],
  ]);
  assert.match(first.summary, /other health insurance/);
  // No record for Pennsylvania, so staff check at any income.
  await check('CHIP', 'US-PA', [[{isPregnant: true, unearned: 9000}, REVIEW]]);
});

test('programs that look at immigration status go to staff, up to their limit', async () => {
  // California, one person and an expected baby: 322% is $5,807, or $7,331 for twins.
  const [within] = await check('CHIP', 'US-CA', [
    [{isPregnant: true, unearned: 5807}, REVIEW],
    [{isPregnant: true, unearned: 5808}, ASK],
    [{isPregnant: true, unearned: 7331}, ASK],
    [{isPregnant: true, unearned: 7332}, NO],
  ]);
  assert.match(within.summary, /Medi-Cal Access Program \(MCAP\)/);
  // Medi-Cal in pregnancy ends at 213%: $3,842, or $4,850 for twins. MCAP goes further, so a denial points to CHIP.
  const [, , points, far] = await check('MEDICAID', 'US-CA', [
    [{isPregnant: true, unearned: 3842}, RENEWED],
    [{isPregnant: true, unearned: 4850}, ASK],
    [{isPregnant: true, unearned: 4851}, NO],
    [{isPregnant: true, unearned: 5808}, NO],
  ]);
  assert.match(points.summary, /run CHIP next/);
  assert.doesNotMatch(far.summary, /run CHIP next/);
});

test('a pregnancy program with no limit on file is not read as no limit or as zero', () => {
  const at = percent => ({income_up_to_percent_with_disregard: percent});
  assert.equal(highestPregnancyPercent([at(200), at(265)]), 265);
  assert.equal(highestPregnancyPercent([at(200), at(null)]), null);
  assert.equal(highestPregnancyPercent([]), null);
  assert.equal(highestPregnancyPercent(null), null);
});

test('Medicaid uses what Nevada and Oregon changed since the CMS table', async () => {
  // Nevada, one person and an expected baby: 200% plus 5 is $3,697, or $4,668 for twins.
  await check('MEDICAID', 'US-NV', [
    [{isPregnant: true, unearned: 3697}, RENEWED],
    [{isPregnant: true, unearned: 3698}, ASK],
    [{isPregnant: true, unearned: 4669}, NO],
    [{unearned: 2196}, NO],
  ]);
  // Oregon children: 305% ($4,057) in Medicaid at every age, and no separate CHIP.
  for (const applicantAge of [0, 5, 18]) {
    await check('MEDICAID', 'US-OR', [
      [{applicantAge, unearned: 4057}, RENEWED],
      [{applicantAge, unearned: 4058}, NO],
    ]);
    await check('CHIP', 'US-OR', [
      [{applicantAge, unearned: 4057}, REVIEW],
      [{applicantAge, unearned: 4058}, NO],
    ]);
  }
});

test('cash and child care help go to staff everywhere, on any date', async () => {
  const child = {householdSize: 2, hasMinorChild: true};
  for (const place of ['US-PA', 'US-IA', 'US-NV', 'US-VI']) {
    await check('TANF', place, [[{...child, earned: 900}, REVIEW]]);
  }
  for (const effectiveDate of ['2027-01-31', '2027-02-01', '2027-03-01']) {
    await check('CCDF', 'US-OK', [[{...child, effectiveDate}, REVIEW]]);
  }
});

test('Texas Medicaid is still decided after February 2027', async () => {
  // A child of 8, one person: 138%, $1,836. The adult group is not covered, so adults go to staff.
  for (const effectiveDate of ['2027-02-28', '2027-03-01', '2027-03-31']) {
    await check('MEDICAID', 'US-TX', [
      [{applicantAge: 8, unearned: 1836, effectiveDate}, RENEWED],
      [{applicantAge: 8, unearned: 1837, effectiveDate}, NO],
      [{unearned: 100, effectiveDate}, REVIEW],
    ]);
  }
  await check('MEDICAID', 'US-TX', [
    [{applicantAge: 8, unearned: 1836, effectiveDate: '2027-04-01'}, REVIEW],
  ]);
});

test('VITA income over the guide amount goes to staff, not a denial', async () => {
  await check('VITA', 'US-PA', [
    [{earned: 5853}, YES],
    [{earned: 5854}, REVIEW],
  ]);
});

test('federal credits use the limits for the filing status', async () => {
  // 2026 EITC, one child: $51,593, or $58,863 on a joint return.
  const oneChild = {householdSize: 2, qualifyingChildren: 1};
  await check('EITC', 'US-PA', [
    [{...oneChild, earned: 4299}, YES],
    [{...oneChild, earned: 4300}, ASK],
    [{...oneChild, earned: 4906}, NO],
    [{...oneChild, earned: 1000, investmentIncomeAnnual: 12_200}, YES],
    [{...oneChild, earned: 1000, investmentIncomeAnnual: 12_201}, NO],
    [{...oneChild, earned: 1000, ssnVerified: false}, ASK],
    [{...oneChild, unearned: 1000}, NO],
    [{applicantAge: 25, earned: 1000}, YES],
    [{applicantAge: 24, earned: 1000}, NO],
    [{applicantAge: 24, householdSize: 2, earned: 1000}, ASK],
  ]);
  // The credit reaches zero at the limit itself: $19,104 in 2025.
  const year2025 = {effectiveDate: '2025-06-01', unearned: 1000};
  await check('EITC', 'US-PA', [
    [{...year2025, earned: 591}, YES],
    [{...year2025, earned: 592}, ASK],
  ]);
  // The Child Tax Credit shrinks over $200,000 ($400,000 joint) and is gone $44,000 later for one child.
  await check('CTC', 'US-PA', [
    [{...oneChild, earned: 20_250}, YES],
    [{...oneChild, earned: 20_251}, ASK],
    [{...oneChild, earned: 36_917}, NO],
    [{...oneChild, unearned: 1000}, ASK],
    [{...oneChild, earned: 208}, ASK],
    [{...oneChild, earned: 209}, YES],
    [{earned: 1000}, NO],
  ]);
  for (const program of ['CDCC', 'TAX_LLC', 'TAX_SAVERS_CREDIT']) {
    await check(program, 'US-PA', [[{earned: 1000}, ASK]]);
  }
  await check('AOTC', 'US-PA', [
    [{earned: 14_999}, ASK],
    [{earned: 15_000}, NO],
  ]);
});

test('from tax year 2026 staff are told which Social Security numbers an education credit needs', async () => {
  for (const [program, school] of [
    ['AOTC', true],
    ['TAX_AOC', true],
    ['TAX_LLC', false],
  ]) {
    const [now, before] = await check(program, 'US-PA', [
      [{earned: 1000}, ASK],
      [{earned: 1000, effectiveDate: '2025-12-31'}, ASK],
    ]);
    assert.match(
      now.summary,
      /The 2026 return also has to show this: A Social Security number that is valid for work/,
    );
    assert.equal(/employer identification number/.test(now.summary), school);
    assert.doesNotMatch(before.summary, /Social Security/);
  }
});

const taxReturn = facts => ({
  agencyFacts: [
    {
      id: 'F-1',
      factCode: 'state_eitc_tax_return',
      factKind: 'income_verification',
      verificationStatus: 'verified',
      reliable: true,
      factValue: {
        taxYear: 2025,
        annualEarnedIncomeCents: 2_000_000,
        annualAgiCents: 2_000_000,
        qualifyingChildren: 1,
        federalEitcEligible: true,
        federalEitcCents: 100_000,
        marriedFilingJointly: false,
        ...facts,
      },
    },
  ],
});

test('jurisdiction earned income credits pay their share of the federal credit', async () => {
  for (const [program, place, credit2025, credit2026] of [
    ['PA_EITC', 'US-PA', 10_000, 10_000],
    ['VA_EITC', 'US-VA', 20_000, 20_000],
    ['IN_EITC', 'US-IN', 10_000, 10_000],
    ['MI_EITC', 'US-MI', 30_000, 30_000],
    ['NM_EITC', 'US-NM', 25_000, 25_000],
    ['DC_EITC', 'US-DC', 100_000, 85_000],
  ]) {
    for (const [taxYear, credit] of [
      [2025, credit2025],
      [2026, credit2026],
    ]) {
      const [result] = await check(program, place, [
        [taxReturn({taxYear}), YES],
      ]);
      assert.equal(
        result.z3Result.model.state_credit_cents,
        credit,
        `${program} ${taxYear}`,
      );
    }
    // 2025, one child: $50,434, or $57,554 on a joint return.
    await check(program, place, [
      [taxReturn({annualAgiCents: 5_043_399}), YES],
      [taxReturn({annualAgiCents: 5_043_400}), NO],
      [taxReturn({annualAgiCents: 5_755_399, marriedFilingJointly: true}), YES],
      [taxReturn({taxYear: 2019}), REVIEW],
    ]);
  }
  await check('PA_EITC', 'US-MD', [[taxReturn({}), NO]]);
  await check('VA_EITC', 'US-MD', [[taxReturn({taxYear: 2030}), NO]]);
});

test('credits with rules of their own go to staff or ask', async () => {
  const noChildren = {
    qualifyingChildren: 0,
    annualEarnedIncomeCents: 1_000_000,
  };
  const [atLimit, full, later] = await check('DC_EITC', 'US-DC', [
    [taxReturn({...noChildren, annualAgiCents: 3_094_100}), REVIEW],
    [taxReturn({...noChildren, annualAgiCents: 1_000_000}), REVIEW],
    [
      taxReturn({...noChildren, annualAgiCents: 1_000_000, taxYear: 2026}),
      REVIEW,
    ],
    [taxReturn({...noChildren, annualAgiCents: 3_094_200}), NO],
  ]);
  // 2025 worksheet: 7.65% of $8,484, less 8.48% of income over $23,288. No amount is published for 2026.
  assert.match(atLimit.summary, /about \$0\.0\d /);
  assert.match(full.summary, /about \$649\.03 /);
  assert.doesNotMatch(later.summary, /about/);
  await check('NM_EITC', 'US-NM', [
    [
      taxReturn({
        ...noChildren,
        annualAgiCents: 1_000_000,
        federalEitcEligible: false,
        federalEitcCents: 0,
      }),
      ASK,
    ],
  ]);
  const california = facts => {
    const facts2025 = taxReturn(facts);
    const {
      taxYear,
      annualEarnedIncomeCents,
      annualAgiCents,
      qualifyingChildren,
    } = facts2025.agencyFacts[0].factValue;
    facts2025.agencyFacts[0].factValue = {
      taxYear,
      annualEarnedIncomeCents,
      annualAgiCents,
      qualifyingChildren,
    };
    return facts2025;
  };
  const [within] = await check('CA_CALEITC', 'US-CA', [
    [california({annualAgiCents: 3_290_100}), YES],
    [california({annualAgiCents: 3_290_200}), NO],
  ]);
  assert.match(within.summary, /up to \$2,016 for 2025/);
});

const phlFact = (factCode, factValue) => ({
  agencyFacts: [
    {
      id: 'F-1',
      factCode,
      factKind: 'income_verification',
      verificationStatus: 'verified',
      reliable: true,
      factValue,
    },
  ],
});

test('the senior tax freeze has no ownership test and counts a spouse', async () => {
  const freeze = facts =>
    phlFact('phl_senior_freeze_rule_facts', {
      annualGrossHouseholdIncomeDollars: 33_500,
      married: false,
      primaryResidence: true,
      ownerOccupied: true,
      spouseAge65OrOlder: false,
      qualifyingSurvivingSpouse: false,
      currentAnnualPropertyTaxDollars: 1600,
      frozenAnnualPropertyTaxDollars: 1200,
      ...facts,
    });
  const widow = {qualifyingSurvivingSpouse: true};
  await check('PHL_SENIOR_FREEZE', 'US-PA-PHL', [
    [{applicantAge: 65, ...freeze()}, YES],
    [{applicantAge: 64, ...freeze()}, NO],
    [{applicantAge: 40, ...freeze({spouseAge65OrOlder: true})}, YES],
    [{applicantAge: 50, ...freeze(widow)}, YES],
    [{applicantAge: 49, ...freeze(widow)}, NO],
  ]);
});

test('PACE is for people 65 or older, and PACENET goes to $33,500 or $41,500', async () => {
  const pace = facts =>
    phlFact('pa_pace_rule_facts', {
      annualGrossHouseholdIncomeDollars: 33_500,
      married: false,
      isPennsylvaniaResident: true,
      prescriptionRetailCostCents: 5000,
      isBrandDrug: false,
      ...facts,
    });
  await check('PA_PACE', 'US-PA', [
    [{applicantAge: 65, ...pace()}, YES],
    [{applicantAge: 64, hasDisability: true, ...pace()}, NO],
    [
      {applicantAge: 65, ...pace({annualGrossHouseholdIncomeDollars: 33_501})},
      NO,
    ],
    [
      {
        applicantAge: 65,
        ...pace({married: true, annualGrossHouseholdIncomeDollars: 41_500}),
      },
      YES,
    ],
  ]);
});

const uesf = (utilityCode, monthlyGrossHouseholdIncomeDollars) =>
  phlFact('phl_uesf_rule_facts', {
    monthlyGrossHouseholdIncomeDollars,
    utilityCode,
    hasTerminationNotice: true,
    serviceTerminated: false,
    utilityArrearsDollars: 500,
    grantInLast12Months: false,
    grantInLast24Months: false,
    approvedGrantLimitDollars: 0,
    liheapSeasonOpen: false,
    appliedForLiheap: false,
  });

const meaf = facts =>
  phlFact('pa_meaf_rule_facts', {
    monthlyGrossHouseholdIncomeDollars: 2660,
    isPecoResidentialCustomer: true,
    countyOfResidence: 'Philadelphia',
    hasTerminationNotice: true,
    serviceTerminated: false,
    hasPaymentArrangementUnder2021Order: false,
    terminationAmountDueDollars: 500,
    customerPaymentDollars: 0,
    otherGrantsDollars: 0,
    pecoAgreedToOtherTerms: false,
    meafGrantInLast12Months: false,
    ...facts,
  });

test('MEAF pays a PECO bill up to 200 percent of poverty, once in 12 months, in every county PECO serves', async () => {
  // PECO's page prints $2,660 a month for one person and $5,500 for four, for 2026.
  const [philadelphia] = await check('PA_MEAF', 'US-PA-PHL', [
    [meaf(), YES],
    [meaf({monthlyGrossHouseholdIncomeDollars: 2661}), NO],
    [
      {householdSize: 4, ...meaf({monthlyGrossHouseholdIncomeDollars: 5500})},
      YES,
    ],
    [
      {householdSize: 4, ...meaf({monthlyGrossHouseholdIncomeDollars: 5501})},
      NO,
    ],
    [meaf({meafGrantInLast12Months: true}), NO],
    [meaf({isPecoResidentialCustomer: false}), NO],
    [meaf({hasTerminationNotice: false}), NO],
    [
      meaf({
        hasTerminationNotice: false,
        hasPaymentArrangementUnder2021Order: true,
      }),
      YES,
    ],
    [meaf({terminationAmountDueDollars: 1250}), YES],
    [meaf({terminationAmountDueDollars: 1251}), ASK],
    [
      meaf({
        terminationAmountDueDollars: 1400,
        customerPaymentDollars: 100,
        otherGrantsDollars: 50,
      }),
      YES,
    ],
    [
      meaf({terminationAmountDueDollars: 3000, pecoAgreedToOtherTerms: true}),
      YES,
    ],
    // The record puts a Philadelphia case in another county.
    [meaf({countyOfResidence: 'Bucks'}), ASK],
  ]);
  assert.match(
    philadelphia.summary,
    /grant of \$500\.00 .* Apply at Utility Emergency Services Fund \(Philadelphia County\)/,
  );
  // A PECO customer outside Philadelphia applies at their own county's agency.
  const [chester] = await check('PA_MEAF', 'US-PA', [
    [meaf({countyOfResidence: 'Chester'}), YES],
    [
      meaf({
        countyOfResidence: 'Chester',
        monthlyGrossHouseholdIncomeDollars: 2661,
      }),
      NO,
    ],
  ]);
  assert.match(chester.summary, /Apply at Human Services, Inc\. \(Chester/);
  await check('PA_MEAF', 'US-VA', [[meaf(), NO]]);
});

test('a household over the UESF limit for a PECO bill is pointed to MEAF, up to the MEAF limit', async () => {
  // 150% of poverty is $1,995 for one person and 200% is $2,660.
  const [, within, atLimit, over, water] = await check(
    'PHL_UESF',
    'US-PA-PHL',
    [
      [uesf('PECO', 1995), YES],
      [uesf('PECO', 1996), NO],
      [uesf('PECO', 2660), NO],
      [uesf('PECO', 2661), NO],
      [uesf('PWD', 3991), NO],
    ],
  );
  assert.match(within.summary, /150% FPL.*200% FPL.*run MEAF next/);
  assert.match(atLimit.summary, /run MEAF next/);
  assert.doesNotMatch(over.summary, /MEAF/);
  assert.doesNotMatch(water.summary, /MEAF/);
});

test('LOOP keeps a home that is already enrolled', async () => {
  const loop = alreadyEnrolled =>
    phlFact('phl_loop_rule_facts', {
      annualGrossHouseholdIncomeDollars: 103_050,
      ownerOccupiedYears: 12,
      qualifyingPurchaseAssistance: false,
      primaryResidence: true,
      propertyTaxesCurrentOrAgreement: true,
      alreadyEnrolled,
      enrolledBefore2023: false,
      oneYearAssessmentIncreaseBps: 0,
      fiveYearAssessmentIncreaseBps: 0,
      priorYearAssessmentDollars: 100_000,
      fiveYearLowAssessmentDollars: 90_000,
      currentAssessmentDollars: 180_000,
    });
  const [enrolled] = await check('PHL_LOOP', 'US-PA-PHL', [
    [loop(true), YES],
    [loop(false), NO],
  ]);
  assert.equal(enrolled.z3Result.model.benefit_amount_dollars, 0);
  assert.match(enrolled.summary, /already enrolled/);
});

test('LOOP income limits run through 2027, with 150% for homes enrolled before 2023', async () => {
  const loop = (income, enrolledBefore2023, effectiveDate) => ({
    ...phlFact('phl_loop_rule_facts', {
      annualGrossHouseholdIncomeDollars: income,
      ownerOccupiedYears: 12,
      qualifyingPurchaseAssistance: false,
      primaryResidence: true,
      propertyTaxesCurrentOrAgreement: true,
      alreadyEnrolled: true,
      enrolledBefore2023,
      oneYearAssessmentIncreaseBps: 0,
      fiveYearAssessmentIncreaseBps: 0,
      priorYearAssessmentDollars: 100_000,
      fiveYearLowAssessmentDollars: 90_000,
      currentAssessmentDollars: 180_000,
    }),
    effectiveDate,
  });
  await check('PHL_LOOP', 'US-PA-PHL', [
    [loop(103_050, false, '2027-01-01'), YES],
    [loop(103_051, false, '2027-01-01'), NO],
    // The City says less than 150% of the area median, $128,850 for one person.
    [loop(128_849, true, '2027-12-31'), YES],
    [loop(128_850, true, '2027-12-31'), NO],
    [loop(50_000, false, '2028-01-01'), REVIEW],
  ]);
});

test('water bill help asks about a special hardship over 150% of poverty', async () => {
  const tap = annualGrossHouseholdIncomeCents =>
    phlFact('phl_tap_rule_facts', {
      annualGrossHouseholdIncomeCents,
      pwdAccountHolder: true,
      monthlyWaterBillCents: 9000,
    });
  await check('PHL_TAP', 'US-PA-PHL', [
    [tap(2_394_000), YES],
    [tap(2_394_001), ASK],
  ]);
});

test('the Homestead Exemption does not go with LOOP or an abatement', async () => {
  const fact = (id, factCode, factValue) => ({
    id,
    factCode,
    factKind: 'residency_verification',
    verificationStatus: 'verified',
    reliable: true,
    factValue,
  });
  const owner = fact('F-1', 'owner_occupied', {isOwnerOccupied: true});
  const relief = hasTaxAbatementOrLoop =>
    fact('F-2', 'homestead_other_relief', {hasTaxAbatementOrLoop});
  await check('PHL_HOMESTEAD', 'US-PA-PHL', [
    [{agencyFacts: [owner, relief(false)]}, YES],
    [{agencyFacts: [owner, relief(true)]}, NO],
    [{agencyFacts: [owner]}, ASK],
  ]);
});

test('an answer added to a newer record is not a conflict, a changed answer is', () => {
  const record = (id, factValue) => ({
    id,
    programCode: 'PHL_SENIOR_FREEZE',
    factCode: 'phl_senior_freeze_rule_facts',
    verificationStatus: 'verified',
    reliable: true,
    factValue,
  });
  const conflicts = (...values) =>
    detectVerifiedFactConflicts(
      values.map((value, index) => record(`F-${index}`, value)),
      'PHL_SENIOR_FREEZE',
    ).length;
  assert.equal(
    conflicts({married: true}, {married: true, ownerOccupied: true}),
    0,
  );
  assert.equal(conflicts({married: true}, {married: false}), 1);
});

test('the BIRT small business exemption follows the tax year', async () => {
  const [ended] = await check('PHL_BIRT_EXEMPT', 'US-PA-PHL', [
    [{businessGrossReceiptsAnnual: 50_000, isPhiladelphiaBusiness: true}, NO],
    [
      {
        businessGrossReceiptsAnnual: 50_000,
        isPhiladelphiaBusiness: true,
        effectiveDate: '2024-12-31',
      },
      YES,
    ],
    // $75,000 for tax year 2015, $100,000 from 2016.
    ...[
      [75_000, '2015-12-31', YES],
      [75_001, '2015-12-31', NO],
      [100_000, '2024-12-31', YES],
      [100_001, '2024-12-31', NO],
      [1, '2025-01-01', NO],
    ].map(([businessGrossReceiptsAnnual, effectiveDate, outcome]) => [
      {
        businessGrossReceiptsAnnual,
        effectiveDate,
        isPhiladelphiaBusiness: true,
      },
      outcome,
    ]),
  ]);
  assert.match(ended.summary, /no small business exemption for tax year 2026/);
});

test('PHL City ID starts at 13 with no consent rule at 13', async () => {
  const resident = {isPhiladelphiaResident: true};
  await check('PHL_CITY_ID', 'US-PA-PHL', [
    [{...resident, applicantAge: 13}, YES],
    [{...resident, applicantAge: 12}, NO],
  ]);
});

test('SNAP deductions: the shelter cap, and what an older member adds', async () => {
  // Pennsylvania, one person, $1,500 unearned: $1,283 after the $217 standard deduction, and half of that is $642.
  const base = {unearned: 1500, shelterCosts: 1600, medicalExpenses: 100};
  const net = async facts =>
    (await decide('SNAP', 'US-PA', {...base, ...facts})).z3Result.model
      .net_income;
  // $958 of shelter costs over half of income, held to the $769 cap. Medical costs do not count.
  assert.equal(await net({applicantAge: 59}), 1283 - 769);
  // From age 60, or with a disability, there is no cap, and medical costs over $35 come off first.
  const withoutCap = 1500 - 217 - 65 - (1600 - 609);
  assert.equal(await net({applicantAge: 60}), withoutCap);
  assert.equal(await net({applicantAge: 59, hasDisability: true}), withoutCap);
});

test('a decision needs one proved answer', async () => {
  const request = {earned: 1000};
  for (const program of ['SNAP', 'MEDICAID', 'LIFELINE']) {
    const proved = await decide(program, 'US-PA', request);
    assert.notEqual(proved.outcome, REVIEW, program);
    for (const broken of [
      {uniqueness: 'sat'},
      {uniqueness: 'unknown'},
      {status: 'unknown'},
    ]) {
      const {outcome} = await decide(program, 'US-PA', {
        ...request,
        solver: async job => ({...(await runZ3(job)), ...broken}),
      });
      assert.equal(outcome, REVIEW, `${program} ${JSON.stringify(broken)}`);
    }
  }
});
