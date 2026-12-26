// Expedited SNAP service: benefits by the seventh calendar day after filing (7 CFR 273.2(i)).
import {MissingSharedFigure, sharedFiguresOn} from './shared-rule-figures.js';

const cents = dollars => Math.round((Number(dollars) || 0) * 100);

// Utility bills an applicant can check, with the kind of utility allowance each one alone is worth.
const HEATING_OR_COOLING = 'heating-and-cooling';
const UTILITY_BILLS = {
  heating: HEATING_OR_COOLING,
  cooling: HEATING_OR_COOLING,
  electricity: 'electricity',
  gas: 'gas-and-fuel',
  water: 'water',
  sewer: 'sewage',
  trash: 'trash',
  phone: 'telephone',
};
// Energy assistance also gives an older or disabled member's household the heating and cooling allowance.
const ENERGY_ASSISTANCE = 'energy_assistance';
const FARM_WORK = ['no', 'pay_ended_or_not_started', 'other_income'];

/** Problems with the answers only the expedited service questions send. All of them may be left out. */
export function expeditedSnapAnswerProblems(body) {
  const problems = [];
  const {utilityBills, utilityCosts, farmWork, shelterCosts} = body;
  const known = [...Object.keys(UTILITY_BILLS), ENERGY_ASSISTANCE];
  if (
    utilityBills !== undefined &&
    utilityBills !== null &&
    !(
      Array.isArray(utilityBills) &&
      utilityBills.length <= known.length &&
      utilityBills.every(bill => known.includes(bill))
    )
  ) {
    problems.push(`utilityBills must be a list of: ${known.join(', ')}.`);
  }
  if (
    utilityCosts !== undefined &&
    !(
      Number.isFinite(utilityCosts) &&
      utilityCosts >= 0 &&
      utilityCosts <= (shelterCosts ?? 0)
    )
  ) {
    problems.push(
      'utilityCosts must be a dollar amount that is part of shelterCosts.',
    );
  }
  if (
    farmWork !== undefined &&
    farmWork !== null &&
    !FARM_WORK.includes(farmWork)
  ) {
    problems.push(`farmWork must be one of: ${FARM_WORK.join(', ')}.`);
  }
  return problems;
}

/** The amounts in the farm work question (7 CFR 273.10(e)(3)), for the Apply page. */
export function farmWorkQuestionFigures(day) {
  const figures = sharedFiguresOn(day);
  try {
    return {
      newJobPay: figures.dollars('snap.msfw.new-source-income-threshold-cents'),
      daysBefore: figures.value('snap.msfw.new-source-lookback-days'),
      daysAfter: figures.value('snap.msfw.new-source-days-after-application'),
    };
  } catch (error) {
    if (error instanceof MissingSharedFigure) return null;
    throw error;
  }
}

// Which allowance the checked bills lead to (7 CFR 273.9(d)(6)(iii)), or null when they lead to none.
function allowanceKind(profile, figures) {
  const kinds = profile.utilityBills
    .filter(bill => bill !== ENERGY_ASSISTANCE)
    .map(bill => UTILITY_BILLS[bill]);
  const olderOrDisabled =
    profile.applicantAge >= 60 || profile.hasDisability || profile.ssiRecipient;
  const helped =
    profile.utilityBills.includes(ENERGY_ASSISTANCE) &&
    (olderOrDisabled ||
      !figures.value('snap.sua.liheap-requires-elderly-disabled'));
  if (helped || kinds.includes(HEATING_OR_COOLING)) return HEATING_OR_COOLING;
  const count = new Set(kinds).size;
  if (count >= figures.value('snap.sua.lua-min-utilities')) return 'limited';
  return kinds[0] ?? null;
}

// The places in a jurisdiction that have their own allowance, where the form does not ask which one applies.
const PLACES = {
  'US-NY': [
    {jurisdiction_code: 'NY'},
    {jurisdiction_code: 'NY', lives_in_nassau_or_suffolk: true},
    {jurisdiction_code: 'NYC'},
  ],
  'US-NY-NYC': [{jurisdiction_code: 'NYC'}],
  'US-AK': [
    'central',
    'northern',
    'northwest',
    'southcentral',
    'southeast',
    'southwest',
  ].map(area => ({jurisdiction_code: 'AK', alaska_utility_area: area})),
};

/** The lowest and highest allowance in cents, or null when the shared rules have none for this kind, place and day. */
function allowanceRange(kind, profile, figures) {
  try {
    return publishedAllowances(kind, profile, figures);
  } catch (error) {
    if (error instanceof MissingSharedFigure) return null;
    throw error;
  }
}

function publishedAllowances(kind, {jurisdictionCode, householdSize}, figures) {
  const places = PLACES[jurisdictionCode] || [
    {jurisdiction_code: jurisdictionCode.split('-')[1] || 'US'},
  ];
  const amounts = [];
  for (const place of places) {
    const facts = {
      lives_in_nassau_or_suffolk: false,
      alaska_utility_area: 'central',
      ...place,
      snap_utility_allowance_kind: kind,
      hh: Math.max(1, householdSize || 1),
    };
    const id = 'snap.standard-utility-allowance';
    if (!figures.value(`${id}.published`, facts)) return null;
    amounts.push(figures.value(id, facts));
  }
  return {low: Math.min(...amounts), high: Math.max(...amounts)};
}

/**
 * What a household's answers show about expedited service, as fields for its SNAP result:
 *   expeditedService       the deadline, when the answers show it is entitled
 *   expeditedServiceCheck  what staff still have to find out, when that could make it entitled
 * A profile with no jurisdictionCode is in a place with no standard allowance, so only its own costs count.
 */
export function expeditedSnapService(profile, day) {
  const figures = sharedFiguresOn(day);
  const costs = cents(profile.utilityCosts);
  const rent = cents(profile.shelterCosts) - costs;
  const entitled = ({
    utilities = costs,
    destitute = profile.farmWork === 'pay_ended_or_not_started',
  } = {}) =>
    figures.value('snap.exp.entitled', {
      'hh.monthly_gross_income':
        cents(profile.monthlyEarnedIncome) +
        cents(profile.monthlyUnearnedIncome),
      liquid_resources: cents(profile.countableResources),
      'hh.monthly_rent_or_mortgage_and_utilities': rent + utilities,
      'hh.migrant_or_seasonal_farmworker_destitute': destitute,
    });
  const range = kind =>
    profile.jurisdictionCode
      ? allowanceRange(kind, profile, figures)
      : {low: 0, high: 0};
  // A household may use its own costs where they are higher than the allowance.
  const withAllowance = amount =>
    entitled({utilities: Math.max(costs, amount)});

  try {
    const answered = Array.isArray(profile.utilityBills);
    const kind = answered ? allowanceKind(profile, figures) : null;
    const allowance = kind ? range(kind) : {low: 0, high: 0};
    if (withAllowance(allowance?.low ?? 0)) {
      return {
        expeditedService: {
          days: figures.value('snap.exp.issue-days'),
          authority: '7 CFR 273.2(i)',
        },
      };
    }
    const check = [];
    if (!profile.farmWork && entitled({destitute: true})) {
      check.push('farm_work');
    }
    if (!answered) {
      const largest = range(HEATING_OR_COOLING);
      if (!largest || withAllowance(largest.high)) check.push('utility_bills');
    } else if (!allowance) {
      check.push('utility_allowance');
    } else if (withAllowance(allowance.high)) {
      check.push('utility_area');
    }
    return check.length ? {expeditedServiceCheck: check} : {};
  } catch (error) {
    if (error instanceof MissingSharedFigure) {
      return {expeditedServiceCheck: ['no_rule']};
    }
    throw error;
  }
}
