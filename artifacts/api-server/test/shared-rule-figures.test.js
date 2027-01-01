// The release of the shared rules this portal carries, and how figures are read from it.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  MissingSharedFigure,
  SHARED_RULES_RELEASE,
  figure,
  sharedFiguresOn,
} from '../src/eligibility/shared-rule-figures.js';
import {philadelphiaRules} from '../src/eligibility/program-evaluators.js';
import {PROGRAM_CATALOG} from '../src/eligibility/program-catalog.js';

const folder = new URL('../src/eligibility/shared-rules/', import.meta.url);
const today = sharedFiguresOn('2026-12-25');

test('the copied rules engine is the one the release was published with', () => {
  const engine = readFileSync(new URL('rule-book.js', folder), 'utf8');
  assert.equal(
    createHash('sha256').update(engine, 'utf8').digest('hex'),
    SHARED_RULES_RELEASE.engineSha256,
  );
  assert.match(SHARED_RULES_RELEASE.commit, /^[0-9a-f]{40}$/);
});

test('every copied rule still has the fingerprint the release gave it', () => {
  const {rules} = JSON.parse(
    readFileSync(new URL('release.json', folder), 'utf8'),
  );
  assert.ok(rules.length > 200);
  for (const {sha256, record} of rules) {
    assert.equal(
      createHash('sha256').update(JSON.stringify(record), 'utf8').digest('hex'),
      sha256,
      record.id,
    );
  }
});

test('a figure is read for the day of the case', () => {
  assert.equal(sharedFiguresOn('2026-12-31').ssi().individualRate, 994);
  assert.equal(sharedFiguresOn('2027-01-01').ssi().individualRate, 1029);
  assert.equal(sharedFiguresOn('2025-12-31').stateEitc('dc').ratePercent, 100);
  assert.equal(sharedFiguresOn('2026-12-31').stateEitc('dc').ratePercent, 85);
});

test('a date the release does not cover has no figure, never an old one', () => {
  for (const [day, read] of [
    ['2027-10-01', figures => figures.snap('US-PA')],
    ['2026-09-30', figures => figures.snap('US-PA')],
    ['2028-01-01', figures => figures.ssi()],
    // Open-ended in the shared rules, but replaced every year.
    ['2027-04-01', figures => figures.poverty(1, 'US-PA')],
    ['2027-07-01', figures => figures.wicMonthlyLimit(1, 'US-PA')],
    ['2026-12-25', figures => figures.medicaid('US-AS')],
    ['2026-06-30', figures => figures.medicaidOlderOrDisabled('US-VA')],
  ]) {
    assert.throws(() => read(sharedFiguresOn(day)), MissingSharedFigure, day);
  }
  assert.equal(sharedFiguresOn('2027-03-31').poverty(1, 'US-PA'), 15_960);
});

test('an answer can name the shared rules behind it', () => {
  const figures = sharedFiguresOn('2026-12-25');
  figures.poverty(2, 'US-HI');
  assert.deepEqual([...figures.rulesRead].sort(), [
    'fpl.annual.each-additional-person.hawaii',
    'fpl.annual.first-person.hawaii',
  ]);
});

test('no program carries an income limit of its own', () => {
  for (const program of PROGRAM_CATALOG) {
    assert.ok(
      !Object.values(program).some(value => typeof value === 'number'),
      program.code,
    );
  }
});

test('SSI takes $20 off any income, then $65 and half of earnings', () => {
  // 20 CFR 416.1112(c) and 416.1124(c)(12).
  assert.deepEqual(today.ssiIncomeExclusions(), {general: 20, earned: 65});
});

test('LOOP has its limits for 2027, and none after', () => {
  // City of Philadelphia, 120% of area median income; 10 years, 50% in one year or 75% in five.
  const loop = philadelphiaRules('PHL_LOOP', sharedFiguresOn('2027-12-31'));
  assert.equal(loop.annualIncomeLimit120Ami[1], 103_050);
  assert.equal(loop.annualIncomeLimit120Ami[10], 217_900);
  assert.deepEqual(
    [
      loop.minOwnerOccupiedYears,
      loop.oneYearAssessmentIncreaseBps,
      loop.fiveYearAssessmentIncreaseBps,
    ],
    [10, 5000, 7500],
  );
  assert.throws(
    () => philadelphiaRules('PHL_LOOP', sharedFiguresOn('2028-01-01')),
    MissingSharedFigure,
  );
});

test('limits inside shared yes or no tests are the ones those tests decide by', () => {
  const uesf = philadelphiaRules('PHL_UESF', today);
  const seniorFreeze = philadelphiaRules('PHL_SENIOR_FREEZE', today);
  const cityId = philadelphiaRules('PHL_CITY_ID', today);
  assert.deepEqual(
    [
      uesf.pecoIncomeLimitFplPercent,
      uesf.pwdIncomeLimitFplPercent,
      uesf.pwdArrearsMinimumDollars,
      seniorFreeze.minimumAge,
      seniorFreeze.singleIncomeLimitDollars,
      seniorFreeze.marriedIncomeLimitDollars,
      cityId.minAge,
    ],
    [150, 300, 75, 65, 33_500, 41_500, 13],
  );
  // Each limit is checked on both sides against the shared test it was read from.
  const turnsAt = (id, facts, limit, below) => {
    assert.equal(today.value(id, facts(limit)), true, id);
    assert.equal(today.value(id, facts(limit + (below ? -1 : 1))), false, id);
  };
  for (const [married, limit] of [
    [false, seniorFreeze.singleIncomeLimitDollars],
    [true, seniorFreeze.marriedIncomeLimitDollars],
  ]) {
    turnsAt(
      'fr-phl-tax-freeze-income',
      dollars => ({gross_annual_income: dollars * 100, married}),
      limit,
    );
  }
  turnsAt(
    'fr-phl-tax-freeze-age',
    age => ({age}),
    seniorFreeze.minimumAge,
    true,
  );
  for (const [provider, percent] of [
    ['PECO', uesf.pecoIncomeLimitFplPercent],
    ['PWD', uesf.pwdIncomeLimitFplPercent],
  ]) {
    turnsAt(
      'fr-phl-uesf-income-175fpl',
      income => ({
        utility_provider: provider,
        federal_poverty_level: 10_000,
        gross_monthly_income: income,
      }),
      percent * 100,
    );
  }
  turnsAt(
    'fr-phl-uesf-shutoff-emergency',
    dollars => ({
      utility_provider: 'PWD',
      has_shutoff_notice: false,
      utility_service_terminated: false,
      utility_arrearage_balance: dollars * 100,
    }),
    uesf.pwdArrearsMinimumDollars,
    true,
  );
  // This one asks that everyone old enough can have the card, so it fails only at the minimum age and over.
  const refused = age =>
    today.value('ontology.phl-city-id-residency', {
      is_phl_resident: true,
      age,
      identity_verified: true,
      phl_city_id_eligible: false,
    });
  assert.deepEqual(
    [refused(cityId.minAge), refused(cityId.minAge - 1)],
    [false, true],
  );
});

test('a shared test worded any other way gives no figure', () => {
  const age = 'fr-phl-tax-freeze-age';
  const expected = {op: 'ge', args: [{fact: 'age'}, figure('minimumAge')]};
  assert.deepEqual(today.figuresInTest(age, expected), {minimumAge: 65});
  for (const [id, wording] of [
    [age, {...expected, op: 'gt'}],
    [age, {op: 'ge', args: [figure('minimumAge'), {fact: 'age'}]}],
    [age, {op: 'ge', args: [{fact: 'age'}]}],
    [age, {op: 'ge', args: [{fact: 'age'}, 65, figure('minimumAge')]}],
    ['fr-phl-tax-freeze-income', expected],
    ['no-such-rule', expected],
  ]) {
    assert.throws(() => today.figuresInTest(id, wording), MissingSharedFigure);
  }
});

test('Philadelphia and Pennsylvania figures come from the shared rules', () => {
  const picked = (program, names, day = '2026-12-25') => {
    const rules = philadelphiaRules(program, sharedFiguresOn(day));
    return names.map(name => rules[name]);
  };
  // PACE frequently asked questions: $14,500 and $17,700 for PACE, $33,500 and $41,500 for PACENET.
  assert.deepEqual(
    picked('PA_PACE', [
      'minimumAge',
      'paceSingleIncomeLimitDollars',
      'paceMarriedIncomeLimitDollars',
      'pacenetSingleIncomeLimitDollars',
      'pacenetMarriedIncomeLimitDollars',
      'paceGenericCopayDollars',
      'paceBrandCopayDollars',
      'pacenetGenericCopayDollars',
      'pacenetBrandCopayDollars',
    ]),
    [65, 14_500, 17_700, 33_500, 41_500, 6, 9, 8, 15],
  );
  // Philadelphia Water Department: 2%, 2.5% or 3% of income, and never under $12.
  assert.deepEqual(
    picked('PHL_TAP', [
      'incomeLimitFplPercent',
      'tierCutoffsFplPercent',
      'tierBillShareBasisPoints',
      'minimumMonthlyBillCents',
    ]),
    [150, [50, 100, 150], [200, 250, 300], 1200],
  );
  assert.deepEqual(
    picked('PHL_UESF', [
      'pecoGrantLimitDollars',
      'pwdGrantLimitDollars',
      'pecoMonthsBetweenGrants',
      'pwdMonthsBetweenGrants',
    ]),
    [1250, 3000, 12, 24],
  );
  // City of Philadelphia, low income tax freeze page.
  assert.deepEqual(
    picked('PHL_TAX_FREEZE', [
      'singleIncomeLimitDollars',
      'marriedIncomeLimitDollars',
    ]),
    [33_500, 41_500],
  );
  // PHDC income guidelines, more than 8 people.
  const [repairs] = picked('PHL_BSRP', ['annualIncomeLimitByHouseholdSize']);
  assert.equal(repairs.perAdditional, 9800);
  // Phila. Code 19-1508: 1.5% in each year a refund can still be claimed for.
  for (const taxYear of [2021, 2024, 2025, 2026]) {
    const {lowIncomeRateBps} = philadelphiaRules('PHL_WAGE_TAX_REFUND', today, {
      taxYear,
    });
    assert.equal(lowIncomeRateBps, 150, String(taxYear));
  }
  // City of Philadelphia, 150% of area median income, for homes enrolled before 2023.
  for (const [day, one, ten] of [
    ['2026-06-29', 125_400, 265_100],
    ['2026-06-30', 128_850, 272_400],
    ['2027-12-31', 128_850, 272_400],
  ]) {
    const [limits] = picked('PHL_LOOP', ['annualIncomeLimit150Ami'], day);
    assert.deepEqual([limits[1], limits[10]], [one, ten], day);
  }
});

test('children’s coverage limits match the CMS table', () => {
  assert.equal(today.medicaid('US-CA').chip, 317);
  // New Mexico: 300% before age 6 and 240% from age 6.
  const {children, chip} = today.medicaid('US-NM');
  assert.deepEqual(children, {under1: 300, age1To5: 300, age6To18: 240});
  assert.equal(chip, null);
});

test('Oregon children moved from CHIP to Medicaid on January 1, 2024', () => {
  const before = sharedFiguresOn('2023-12-31').medicaid('US-OR');
  const after = sharedFiguresOn('2024-01-01').medicaid('US-OR');
  assert.deepEqual(
    [before.children, before.chip],
    [{under1: 185, age1To5: 133, age6To18: 133}, 300],
  );
  assert.deepEqual(
    [after.children, after.chip],
    [{under1: 300, age1To5: 300, age6To18: 300}, null],
  );
});

test('a poverty test written another way gives no percentage', () => {
  const income =
    'pa.peco-matching-energy-assistance-fund.income-at-or-below-limit';
  assert.equal(today.percentOfPovertyTest(income), 200);
  for (const [figures, id] of [
    [sharedFiguresOn('2022-07-17'), income],
    [today, 'pa.peco-matching-energy-assistance-fund.months-between-grants'],
    [today, 'pa.peco-matching-energy-assistance-fund.eligible'],
  ])
    assert.throws(() => figures.percentOfPovertyTest(id), MissingSharedFigure);
});

test('Nevada pregnancy percentages change on their own dates', () => {
  for (const [day, percent] of [
    ['2023-12-31', 160],
    ['2024-01-01', 185],
    ['2025-06-30', 185],
    ['2025-07-01', 200],
  ]) {
    assert.equal(sharedFiguresOn(day).medicaid('US-NV').pregnant, percent, day);
  }
});

test('both shared rules on CHIP for pregnancy give the same percentage', () => {
  for (const state of 'CO KY MO NJ RI VA WV'.split(' ')) {
    const program = today
      .pregnancyPrograms(`US-${state}`)
      .find(({kind}) => kind === 'chip_for_pregnant_people');
    const {chipPregnant} = today.medicaid(`US-${state}`);
    assert.equal(program.income_up_to_percent_of_poverty, chipPregnant, state);
    assert.equal(
      program.income_up_to_percent_with_disregard,
      chipPregnant + 5,
      state,
    );
  }
  assert.equal(today.pregnancyPrograms('US-PA'), null);
});

test('both shared rules on SNAP limits give the same percentage', () => {
  for (const state of 'AK CA DC GU HI MD MI NM PA VA'.split(' ')) {
    const {groups} = today.value(
      `snap.categorical-eligibility-limits.${state.toLowerCase()}`,
    );
    assert.deepEqual(
      groups.map(group => group.gross_income_limit_percent_of_poverty),
      [today.snapBroadBasedPercent(`US-${state}`, {})],
      state,
    );
    assert.equal(
      today.snapBroadBasedKeepsNetTest(`US-${state}`),
      state === 'NM',
      state,
    );
  }
});

test('income exactly at the SNAP limit does not pass where the jurisdiction says it must be under', () => {
  for (const state of ['NJ', 'NM', 'OR']) {
    const percent = today.snapBroadBasedPercent(`US-${state}`, {});
    assert.equal(percent, state === 'NJ' ? 185 : 200);
    assert.equal(
      today.snapIncomeMustBeUnderLimit(`US-${state}`, percent),
      true,
      state,
    );
    // The two shared rules have to agree on the percentage.
    assert.throws(
      () => today.snapIncomeMustBeUnderLimit(`US-${state}`, percent - 5),
      MissingSharedFigure,
    );
  }
  assert.equal(today.snapIncomeMustBeUnderLimit('US-PA', 200), false);
});

test('Guam and the Virgin Islands use a poverty level of their own', () => {
  assert.equal(today.localPovertyMonthlyCents(1, 'US-PA'), null);
  const {local_poverty_level_monthly_cents_by_household_size: guam} =
    today.value('medicaid.magi-income-standards.gu');
  assert.equal(today.localPovertyMonthlyCents(1, 'US-GU'), guam[1]);
  assert.equal(
    today.localPovertyMonthlyCents(17, 'US-GU'),
    guam[15] + 2 * 40_600,
  );
  assert.throws(
    () => today.localPovertyMonthlyCents(19, 'US-VI'),
    MissingSharedFigure,
  );
});
