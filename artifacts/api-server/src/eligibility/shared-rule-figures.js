// Benefit figures from the shared rules (Nash0984/rules-jawn), read by the date a case is decided for.
//
// shared-rules/release.json is one named release, copied by scripts/pull-shared-rules.mjs, and shared-rules/rule-book.js
// is the rules engine of that release. The figures travel with the portal, so it decides nothing on a newer release
// nobody has tested and keeps working when the shared rules service is down. A figure the release does not have for a
// date throws MissingSharedFigure, which sends the case to staff review.
import {createHash} from 'node:crypto';
import {RuleBook, RuleError} from './shared-rules/rule-book.js';
import pack from './shared-rules/release.json' with {type: 'json'};

for (const {sha256, record} of pack.rules) {
  const actual = createHash('sha256')
    .update(JSON.stringify(record), 'utf8')
    .digest('hex');
  if (actual !== sha256) {
    throw new Error(`Shared rule ${record.id} does not match its fingerprint.`);
  }
}

const book = new RuleBook(pack.rules.map(rule => rule.record));
const records = new Map(pack.rules.map(({record}) => [record.id, record]));
const knownIds = new Set(records.keys());

export const SHARED_RULES_RELEASE = Object.freeze({...pack.release});

export class MissingSharedFigure extends Error {}

export const activeVersions = id =>
  records.get(id)?.versions.filter(v => v.status === 'active') ?? [];

export const citationsOf = version =>
  (version.legal_basis ?? []).map(basis => basis.citation).join('; ');

/**
 * The latest active version of the first of these rules the release has. For a start date or a count of days, which people
 * ask about before the day the rule takes effect. Benefit amounts go through sharedFiguresOn, which reads them by day.
 */
export function latestSharedVersion(...ids) {
  for (const id of ids) {
    const version = activeVersions(id).at(-1);
    if (version) return version;
  }
  throw new MissingSharedFigure(`The shared rules have no ${ids.at(-1)}.`);
}

/** Stands for a figure in the wording `figuresInTest` expects. */
export const figure = name => ({figureNamed: name});

// Whether a shared rule's logic is written exactly as expected, collecting the figure found at each marked place.
function matchesWording(actual, expected, found) {
  if (expected?.figureNamed) {
    found[expected.figureNamed] = actual;
    return Number.isInteger(actual) && actual > 0;
  }
  if (typeof expected !== 'object') return actual === expected;
  const parts = Object.keys(expected);
  return (
    typeof actual === 'object' &&
    actual !== null &&
    Object.keys(actual).length === parts.length &&
    parts.every(part => matchesWording(actual[part], expected[part], found))
  );
}

/** A rule's value in a month like 2027-03. A month before its first version takes that version. */
export function sharedFigureInMonth(id, month) {
  const versions = activeVersions(id);
  const version =
    versions.findLast(({effective}) => effective.from.slice(0, 7) <= month) ??
    versions[0];
  if (!version)
    throw new MissingSharedFigure(`The shared rules have no ${id}.`);
  return version.value;
}

const stateOf = jurisdictionCode =>
  String(jurisdictionCode || '').split('-')[1] || '';

// Figures that change every year but have no end date in the shared rules, with the last month and day of the following
// year they can still be used. Medicaid agencies move to new poverty guidelines by April 1.
const LAST_DAY_NEXT_YEAR = {
  'fpl.annual.first-person.48-states-and-dc': '03-31',
  'fpl.annual.first-person.alaska': '03-31',
  'fpl.annual.first-person.hawaii': '03-31',
  'workbook.constants.vita-income-threshold-annual.us': '12-31',
};

const POVERTY_PLACES = {AK: 'alaska', HI: 'hawaii'};
export const SNAP_ALLOTMENT_AREAS = {
  Urban: 'alaska-urban',
  'Rural 1': 'alaska-rural-1',
  'Rural 2': 'alaska-rural-2',
};

// The jurisdictions whose own rule asks for SNAP gross income under their limit, with the shared test that says so.
// Everywhere else income exactly at the limit passes (7 CFR 273.2(j)(2)(ii)).
const SNAP_INCOME_UNDER_LIMIT = {
  nj: 'fr-nj-snap-gross-income-185fpl',
  nm: 'fr-nm-snap-gross-income-165fpl',
  or: 'fr-or-snap-gross-income-185fpl',
};

const toDollars = cents =>
  typeof cents === 'number'
    ? cents / 100
    : Object.fromEntries(
        Object.entries(cents).map(([key, value]) => [key, value / 100]),
      );

// Agencies publish monthly limits rounded up to the next whole dollar: USDA's SNAP income standards and Medicaid
// income charts both do. The solver rounds the same way.
export function monthlyIncomeLimit(annualGuideline, percentOfPoverty) {
  return Math.ceil((annualGuideline * percentOfPoverty) / 1200);
}

/** Every figure the portal uses on one day. `rulesRead` collects the ids of the shared rules behind an answer. */
export function sharedFiguresOn(day) {
  const rulesRead = new Set();

  const has = id => {
    try {
      book.versionOn(id, day);
      return true;
    } catch (error) {
      if (error instanceof RuleError) return false;
      throw error;
    }
  };

  const value = (id, facts = {}) => {
    try {
      const result = book.value(id, facts, day);
      const lastDay = LAST_DAY_NEXT_YEAR[id];
      if (lastDay) {
        const from = book.versionOn(id, day).effective.from;
        if (day > `${Number(from.slice(0, 4)) + 1}-${lastDay}`) {
          throw new MissingSharedFigure(`${id} is out of date on ${day}.`);
        }
      }
      rulesRead.add(id);
      return result;
    } catch (error) {
      if (error instanceof RuleError) {
        throw new MissingSharedFigure(
          `The shared rules have no ${id} for ${day}.`,
          {cause: error},
        );
      }
      throw error;
    }
  };
  const dollars = id => toDollars(value(id));

  const poverty = (householdSize, jurisdictionCode) => {
    const place =
      POVERTY_PLACES[stateOf(jurisdictionCode)] || '48-states-and-dc';
    const others = Math.max(1, Math.trunc(Number(householdSize) || 1)) - 1;
    return (
      dollars(`fpl.annual.first-person.${place}`) +
      others * dollars(`fpl.annual.each-additional-person.${place}`)
    );
  };

  const householdFacts = (householdSize, jurisdictionCode) => ({
    household_size: householdSize,
    lives_in_alaska: stateOf(jurisdictionCode) === 'AK',
    lives_in_hawaii: stateOf(jurisdictionCode) === 'HI',
  });

  return {
    day,
    rulesRead,
    has,
    value,
    dollars,
    poverty,

    // The year on the poverty guideline in use. Each year's comes out in late January.
    povertyGuidelineYear: () =>
      book
        .versionOn('fpl.annual.first-person.48-states-and-dc', day)
        .effective.from.slice(0, 4),

    // The figures inside a shared yes or no test. A test written any other way than expected is a missing figure, so a
    // changed rule goes to staff and is never misread.
    figuresInTest(id, expected) {
      const found = {};
      const expression = has(id) && book.versionOn(id, day).logic?.expr;
      if (!matchesWording(expression, expected, found)) {
        throw new MissingSharedFigure(`${id} gives no figure on ${day}.`);
      }
      rulesRead.add(id);
      return found;
    },

    // The percentage inside a shared "income is at or below N percent of poverty" test. A test written any other way is a
    // missing figure, so a changed rule goes to staff and is never misread.
    percentOfPovertyTest(id) {
      const expression = has(id) && book.versionOn(id, day).logic?.expr;
      const [income, limit] = expression?.args ?? [];
      const percent = limit?.args?.[0];
      if (
        expression?.op !== 'le' ||
        income?.op !== 'mul' ||
        income.args[0] !== 100 ||
        limit?.op !== 'mul' ||
        !Number.isInteger(percent)
      ) {
        throw new MissingSharedFigure(`${id} gives no percentage on ${day}.`);
      }
      rulesRead.add(id);
      return percent;
    },

    // SNAP amounts in the form the solver reads. Alaska needs the household's area (7 CFR 272.7(c)).
    snap(jurisdictionCode, alaskaArea) {
      const param = name => dollars(`snap.param.${name}`);
      const percent = name => value(`snap.param.${name}`);
      const area =
        value('snap.param.benefit-area-by-jurisdiction')[
          stateOf(jurisdictionCode) || 'US'
        ] || '48-states-and-dc';
      const outside = area !== '48-states-and-dc';
      const ownIncomeLimits = area === 'alaska' || area === 'hawaii';
      const allotmentArea =
        area === 'alaska' ? SNAP_ALLOTMENT_AREAS[alaskaArea] : area;
      if (!allotmentArea) {
        throw new MissingSharedFigure('This Alaska SNAP area is not known.');
      }
      const byArea = (name, key) => toDollars(value(`snap.param.${name}`)[key]);
      const incomeLimit = kind => ({
        ...(ownIncomeLimits
          ? byArea(`${kind}-limit-alaska-hawaii`, area)
          : param(`${kind}-limit`)),
        perAdditional: ownIncomeLimits
          ? byArea(`${kind}-limit-each-additional-member-alaska-hawaii`, area)
          : param(`${kind}-addl`),
      });
      return {
        earnedIncomeDeductionPercent: percent('earned-ded-pct'),
        excessMedicalThreshold: param('medical-threshold'),
        excessShelterHalfIncomePercent: percent('shelter-threshold-pct'),
        householdSharePercent: percent('net-income-pct'),
        initialMonthMinimumAllotment: param('initial-month-min'),
        minimumBenefitHouseholdSize: 2,
        minimumBenefit: outside
          ? byArea('minimum-allotment-outside-48-states', allotmentArea)
          : param('min-benefit'),
        maximumExcessShelterDeduction: outside
          ? byArea('shelter-cap-outside-48-states', area)
          : param('shelter-cap'),
        standardDeduction: outside
          ? byArea('standard-deduction-outside-48-states', area)
          : param('std-ded'),
        maximumAllotment: {
          ...(outside
            ? byArea('maximum-allotment-outside-48-states', allotmentArea)
            : param('tfp')),
          perAdditional: outside
            ? byArea(
                'maximum-allotment-each-additional-member-outside-48-states',
                allotmentArea,
              )
            : param('tfp-addl'),
          size18OrMore: outside
            ? byArea(
                'maximum-allotment-18-or-more-outside-48-states',
                allotmentArea,
              )
            : param('tfp-18-plus'),
        },
        grossMonthlyIncomeLimit: incomeLimit('gross'),
        netMonthlyIncomeLimit: incomeLimit('net'),
        resourceLimitStandard: param('resource-limit'),
        resourceLimitElderlyDisabled: param('resource-limit-ed'),
      };
    },

    // The gross income limit, as a percentage of poverty, under which a household counts as categorically eligible
    // because the jurisdiction gives it a TANF-funded service (7 CFR 273.2(j)(2)). Null where there is none.
    snapBroadBasedPercent(
      jurisdictionCode,
      {elderlyOrDisabled, dependentCareCosts, earnedIncome},
    ) {
      const state = stateOf(jurisdictionCode).toLowerCase();
      if (state === 'ny') {
        const tier = name =>
          value(`register.snap-gross-limit-bps.tier-${name}.ny`);
        if (elderlyOrDisabled || dependentCareCosts)
          return tier('aged-disabled-or-dep-care');
        return tier(earnedIncome ? 'earned-income' : 'general');
      }
      // No such rule at all means no broad-based eligibility there. A rule with no version for the day is a missing figure.
      const id = `snap.state.opt.bbce-gross-pct.${state}`;
      return knownIds.has(id) ? value(id) : null;
    },

    // Most jurisdictions with a limit of their own drop the net income test under it. New Mexico keeps it.
    snapBroadBasedKeepsNetTest(jurisdictionCode) {
      const id = `snap.categorical-eligibility-limits.${stateOf(jurisdictionCode).toLowerCase()}`;
      return knownIds.has(id) && value(id).net_income_test_applies === true;
    },

    // The monthly gross limit at that percentage. The agency's own chart comes first, because agencies round it in
    // different ways, a dollar apart.
    snapBroadBasedLimit(householdSize, jurisdictionCode, percent) {
      const id = `snap.categorical-eligibility-limits.${stateOf(jurisdictionCode).toLowerCase()}`;
      if (!knownIds.has(id)) {
        return this.snapPercentOfPoverty(
          householdSize,
          jurisdictionCode,
          percent,
        );
      }
      const group = value(id).groups.find(
        ({gross_income_limit_percent_of_poverty: groupPercent}) =>
          groupPercent === percent,
      );
      const chart = group?.gross_income_limit_monthly_cents_by_household_size;
      if (!chart) {
        throw new MissingSharedFigure(`${id} has no limit at ${percent}%.`);
      }
      const largest = Math.max(...Object.keys(chart).map(Number));
      const more = Math.max(0, householdSize - largest);
      return (
        (chart[householdSize - more] +
          more * group.each_additional_person_cents) /
        100
      );
    },

    // Whether income has to be under that limit, so income exactly at it does not pass.
    snapIncomeMustBeUnderLimit(jurisdictionCode, percent) {
      const id =
        SNAP_INCOME_UNDER_LIMIT[stateOf(jurisdictionCode).toLowerCase()];
      if (!id) return false;
      const passes = income =>
        value(id, {gross_monthly_income: income, federal_poverty_level: 100});
      if (!passes(percent - 1) || passes(percent + 1)) {
        throw new MissingSharedFigure(`${id} is not at ${percent}%.`);
      }
      return !passes(percent);
    },

    // SNAP keeps one year's poverty guideline from October through September.
    snapPercentOfPoverty(householdSize, jurisdictionCode, percent) {
      const [year, month] = day.split('-').map(Number);
      const start = sharedFiguresOn(`${month >= 10 ? year : year - 1}-10-01`);
      const guideline = start.poverty(householdSize, jurisdictionCode);
      start.rulesRead.forEach(id => rulesRead.add(id));
      return monthlyIncomeLimit(guideline, percent);
    },

    // A pregnant person's Medicaid and CHIP family size counts each baby they expect (42 CFR 435.603(b)).
    magiFamilySize: (householdSize, babiesExpected) =>
      value('medicaid.magi.family-size', {
        household_size: householdSize,
        x_is_pregnant: babiesExpected > 0,
        x_children_expected_to_deliver: babiesExpected,
      }),

    // The monthly Medicaid or CHIP limit at a percentage of poverty that already includes any disregard.
    medicaidMonthlyLimit(familySize, jurisdictionCode, percent) {
      const local = this.localPovertyMonthlyCents(familySize, jurisdictionCode);
      return local
        ? Math.floor((local * percent) / 10_000)
        : monthlyIncomeLimit(poverty(familySize, jurisdictionCode), percent);
    },

    // Programs that cover a pregnancy Medicaid leaves out, or null where the shared rules have no record.
    pregnancyPrograms(jurisdictionCode) {
      const id = `pregnancy.coverage-beyond-medicaid.${stateOf(jurisdictionCode).toLowerCase()}`;
      return knownIds.has(id) ? value(id).programs : null;
    },

    // Guam and the Virgin Islands measure Medicaid income against a poverty level of their own. Null everywhere else.
    localPovertyMonthlyCents(householdSize, jurisdictionCode) {
      const state = stateOf(jurisdictionCode).toLowerCase();
      const standards = value(`medicaid.magi-income-standards.${state}`);
      if (standards.percents_are_of !== 'local_poverty_level') return null;
      const levels =
        standards.local_poverty_level_monthly_cents_by_household_size;
      if (levels[householdSize]) return levels[householdSize];
      const largest = Math.max(...Object.keys(levels).map(Number));
      const more = standards.local_poverty_level_each_more_person_monthly_cents;
      if (!more || !(householdSize > largest)) {
        throw new MissingSharedFigure(
          `${jurisdictionCode} has no poverty level for ${householdSize} people.`,
        );
      }
      return levels[largest] + (householdSize - largest) * more;
    },

    // MAGI percentages before the 5 point disregard in 42 CFR 435.603(d)(4).
    medicaid(jurisdictionCode) {
      const state = stateOf(jurisdictionCode).toLowerCase();
      const standards = value(`medicaid.magi-income-standards.${state}`);
      const children = {
        under1: standards.medicaid_infants_under_1,
        age1To5: standards.medicaid_children_1_to_5,
        age6To18: standards.medicaid_children_6_to_18,
      };
      return {
        adult: standards.medicaid_adult_group,
        age19And20: standards.medicaid_young_adults_19_and_20 ?? null,
        pregnant: standards.medicaid_pregnant_women,
        chipPregnant: standards.chip_pregnant_women,
        children,
        chip: standards.chip_children,
        chipUnderAge: standards.chip_children_under_age,
      };
    },

    // Limits for people who are 65 or older, blind or disabled, or null where the shared rules have no poverty level group
    // for a jurisdiction. New York has none either, and decides everyone in this group at its medically needy level.
    medicaidOlderOrDisabled(jurisdictionCode) {
      const state = stateOf(jurisdictionCode).toLowerCase();
      const id = `medicaid.aged-blind-disabled-standards.${state}`;
      if (!knownIds.has(id)) return null;
      const limits = value(id);
      const percent = limits.poverty_level_group_income_percent;
      if (percent === null && state !== 'ny') return null;
      const resources =
        percent === null
          ? 'medically_needy_resource'
          : 'poverty_level_group_resource_limit';
      const spendDown = limits.medically_needy_resource_individual_cents;
      return {
        incomeLimit: people => {
          if (percent !== null) {
            return monthlyIncomeLimit(
              poverty(people, jurisdictionCode),
              percent,
            );
          }
          const who = people === 1 ? 'individual' : 'couple';
          return limits[`medically_needy_income_${who}_cents`] / 100;
        },
        individualResources: limits[`${resources}_individual_cents`] / 100,
        coupleResources: limits[`${resources}_couple_cents`] / 100,
        // The most one person can hold and still qualify by spending income down on medical bills. Null where no
        // medically needy group covers them.
        spendDownResources:
          limits.medically_needy_covers_aged_blind_disabled &&
          spendDown !== null
            ? spendDown / 100
            : null,
      };
    },

    // What one person can have and still get SSI or a supplement the jurisdiction adds, or null where none is on file.
    ssiLimitWithSupplement(jurisdictionCode) {
      const id = `medicaid.aged-blind-disabled-standards.${stateOf(jurisdictionCode).toLowerCase()}`;
      if (!knownIds.has(id)) return null;
      const cents = value(id).ssi_related_income_individual_cents;
      return cents === null ? null : cents / 100;
    },

    // The dollars taken off income before an SSI or Medicaid limit, read back from the shared computation: the first part
    // of any income, then the first part of earnings.
    ssiIncomeExclusions() {
      const amount = 1_000_000;
      const countable = (earned, unearned) =>
        value('ssi.countable-income-after-exclusions', {
          earned_income: earned,
          unearned_monthly_income: unearned,
        });
      const general = amount - countable(0, amount);
      const earned = amount - 2 * countable(amount, general);
      return {general: general / 100, earned: earned / 100};
    },

    ssi() {
      const rate = who =>
        dollars(
          `drive.fact-register.ssi-federal-benefit-rate-${who}-monthly.us`,
        );
      const resources = who =>
        value(`workbook.constants.ssi-resource-limit-${who}.us`);
      return {
        individualRate: rate('individual'),
        coupleRate: rate('couple'),
        resourceLimitIndividual: resources('individual'),
        resourceLimitCouple: resources('couple'),
      };
    },

    wicMonthlyLimit: (householdSize, jurisdictionCode, babiesExpected = 0) =>
      toDollars(
        value('wic.monthly-income-eligibility-guideline-for-family-size', {
          ...householdFacts(householdSize, jurisdictionCode),
          x_is_pregnant: babiesExpected > 0,
          x_waives_family_size_increase: false,
          x_is_family_member_of_pregnant_woman_and_increase_used: false,
          embryos_or_fetuses_in_utero_in_family: babiesExpected,
        }),
      ),

    schoolMealsMonthlyLimit: (kind, householdSize, jurisdictionCode) =>
      toDollars(
        value(
          `free-and-reduced-price-meals.${kind}-meals-income-eligibility-guideline-for-household-size.monthly`,
          householdFacts(householdSize, jurisdictionCode),
        ),
      ),

    eitc() {
      return {
        single: toDollars(value('federal.eitc.agi-limit.nonjoint')),
        joint: toDollars(value('federal.eitc.agi-limit.joint')),
        investmentIncome: dollars('federal.eitc.investment-income-limit'),
      };
    },

    // The Philadelphia Wage Tax rate, in percent, for people with Pennsylvania tax forgiveness in one tax year.
    lowIncomeWageTaxPercent(taxYear) {
      const inTaxYear = sharedFiguresOn(`${taxYear}-12-31`);
      const percent = inTaxYear.value(
        'register.phl-wage-tax-reduced-rate-bps.default.phl',
      );
      inTaxYear.rulesRead.forEach(id => rulesRead.add(id));
      return percent;
    },

    // Share of the federal credit a jurisdiction pays. The 2025 rules carry that year only.
    stateEitc(state) {
      const rule = name => {
        const for2025 = `workbook.state-eitc.2025.${name}.${state}`;
        return value(
          has(for2025)
            ? for2025
            : `workbook.national-state-eitc.${name}.${state}`,
        );
      };
      return {
        ratePercent: rule('pct-of-federal'),
        refundable: rule('refundable'),
      };
    },

    calEitc(children) {
      const count = Math.min(3, Math.max(0, children));
      return {
        maximumCredit: dollars(`workbook.caleitc.${count}.max-credit.ca`),
        incomeLimit: Math.floor(
          dollars(`workbook.caleitc.${count}.phase-out-end.ca`),
        ),
      };
    },

    bySize(idFor, sizes) {
      return Object.fromEntries(
        sizes.map(size => [size, dollars(idFor(size))]),
      );
    },
  };
}
