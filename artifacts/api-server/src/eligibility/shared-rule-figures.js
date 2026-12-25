// Benefit figures from the shared rules (Nash0984/benefit-and-tax-rules), read by the date a case is decided for.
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
const knownIds = new Set(pack.rules.map(rule => rule.record.id));

export const SHARED_RULES_RELEASE = Object.freeze({...pack.release});

export class MissingSharedFigure extends Error {}

const stateOf = jurisdictionCode =>
  String(jurisdictionCode || '').split('-')[1] || '';

// Figures that change every year but have no end date in the shared rules, with the last month and day of the following
// year they can still be used. Medicaid agencies move to new poverty guidelines by April 1.
const LAST_DAY_NEXT_YEAR = {
  'fpl.annual.first-person.48-states-and-dc': '03-31',
  'fpl.annual.first-person.alaska': '03-31',
  'fpl.annual.first-person.hawaii': '03-31',
  'wic.monthly-income-eligibility-guideline-for-family-size': '06-30',
  'workbook.constants.vita-income-threshold-annual.us': '12-31',
};

const POVERTY_PLACES = {AK: 'alaska', HI: 'hawaii'};
export const SNAP_ALLOTMENT_AREAS = {
  Urban: 'alaska-urban',
  'Rural 1': 'alaska-rural-1',
  'Rural 2': 'alaska-rural-2',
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
        return earnedIncome ? tier('earned-income') : null;
      }
      // No such rule at all means no broad-based eligibility there. A rule with no version for the day is a missing figure.
      const id = `snap.state.opt.bbce-gross-pct.${state}`;
      return knownIds.has(id) ? value(id) : null;
    },

    // SNAP keeps one year's poverty guideline from October through September.
    snapPercentOfPoverty(householdSize, jurisdictionCode, percent) {
      const [year, month] = day.split('-').map(Number);
      const start = sharedFiguresOn(`${month >= 10 ? year : year - 1}-10-01`);
      const guideline = start.poverty(householdSize, jurisdictionCode);
      start.rulesRead.forEach(id => rulesRead.add(id));
      return monthlyIncomeLimit(guideline, percent);
    },

    // MAGI percentages before the 5 point disregard in 42 CFR 435.603(d)(4).
    medicaid(jurisdictionCode) {
      const state = stateOf(jurisdictionCode).toLowerCase();
      const standards = value(`medicaid.magi-income-standards.${state}`);
      // The district lowered its adult limit on January 1, 2026. The register rule has the new one with the disregard in it.
      const adult =
        state === 'dc'
          ? value('register.medicaid-adult-magi-limit-bps.default.dc') - 5
          : standards.medicaid_adult_group;
      const children = {
        under1: standards.medicaid_infants_under_1,
        age1To5: standards.medicaid_children_1_to_5,
        age6To18: standards.medicaid_children_6_to_18,
      };
      return {
        adult,
        age19And20: standards.medicaid_young_adults_19_and_20 ?? null,
        pregnant: standards.medicaid_pregnant_women,
        children,
        chip: standards.chip_children,
        chipUnderAge: standards.chip_children_under_age,
      };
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

    wicMonthlyLimit: (householdSize, jurisdictionCode) =>
      toDollars(
        value('wic.monthly-income-eligibility-guideline-for-family-size', {
          ...householdFacts(householdSize, jurisdictionCode),
          x_is_pregnant: false,
          x_waives_family_size_increase: false,
          x_is_family_member_of_pregnant_woman_and_increase_used: false,
          embryos_or_fetuses_in_utero_in_family: 0,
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
