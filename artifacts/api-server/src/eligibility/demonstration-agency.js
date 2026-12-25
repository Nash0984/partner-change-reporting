// The made-up agency that lets visitors try the public Apply page on a demonstration site.
//
// DEMONSTRATION_AGENCY=true turns it on, and only while no real agency is set (AGENCY_KEY). Alder Valley and its agency do
// not exist. Nothing a visitor enters is saved: these routes never touch the database, the page does not ask for a name,
// contact details or a signature, and its last step stays in the browser. Setting AGENCY_KEY instead would hide the
// platform owner's account on a site with one address, and a new database has no published rule packages, so every program
// would answer "manual review".
import {createPlatformHealthRateCheck} from '../platform-health/routes.js';
import {validateProfileInput} from './ex-parte-engine.js';
import {findProgram} from './program-catalog.js';
import {runZ3} from './z3-engine.js';

const JURISDICTION_CODE = 'ALDER-VALLEY';
const JURISDICTION_NAME = 'Alder Valley';
const PROGRAM_CODES = ['SNAP', 'MEDICAID', 'WIC', 'NSLP', 'LIHEAP', 'LIFELINE'];

export const DEMONSTRATION_SCOPE = Object.freeze({
  demonstration: true,
  agencyKey: 'alder-valley-demonstration',
  agencyName: 'Alder Valley Department of Human Services',
  themeId: 'uswds',
  jurisdictionCode: JURISDICTION_CODE,
  jurisdictionName: JURISDICTION_NAME,
  enabledPrograms: PROGRAM_CODES,
  locked: true,
  lockedByEnv: true,
});

export const DEMONSTRATION_RULES_VERSION = 'federal-figures-2026-10';

// 2026 HHS poverty guidelines, 48 contiguous states and DC (yearly dollars), as reprinted at 91 FR 23050.
const POVERTY_GUIDELINE_FIRST_PERSON = 15_960;
const POVERTY_GUIDELINE_EACH_ADDITIONAL = 5_680;

// SNAP figures for October 1, 2026 to September 30, 2027, 48 states and DC.
// https://www.usda.gov/sites/default/files/guidance-documents/fna.snap-cola2027.pdf
export const SNAP_FIGURES_FY2027 = {
  earnedIncomeDeductionPercent: 20,
  excessMedicalThreshold: 35,
  excessShelterHalfIncomePercent: 50,
  maximumExcessShelterDeduction: 769,
  householdSharePercent: 30,
  initialMonthMinimumAllotment: 10,
  minimumBenefitHouseholdSize: 2,
  minimumBenefit: 25,
  standardDeduction: {1: 217, 2: 217, 3: 217, 4: 229, 5: 268, 6: 308},
  maximumAllotment: {
    1: 306,
    2: 562,
    3: 808,
    4: 1023,
    5: 1217,
    6: 1463,
    7: 1616,
    8: 1841,
    perAdditional: 225,
  },
  grossMonthlyIncomeLimit: {
    1: 1729,
    2: 2345,
    3: 2960,
    4: 3575,
    5: 4191,
    6: 4806,
    7: 5421,
    8: 6037,
    perAdditional: 616,
  },
  netMonthlyIncomeLimit: {
    1: 1330,
    2: 1804,
    3: 2277,
    4: 2750,
    5: 3224,
    6: 3697,
    7: 4170,
    8: 4644,
    perAdditional: 474,
  },
};
const SNAP_RESOURCE_LIMIT = 3_000;
const SNAP_RESOURCE_LIMIT_OLDER_OR_DISABLED = 4_750;

export function isDemonstrationAgencyOn(env = {}) {
  return env?.DEMONSTRATION_AGENCY === 'true' && !env?.AGENCY_KEY;
}

export function isDemonstrationRoute(method, path) {
  return (
    (method === 'GET' && path === '/v1/eligibility/programs') ||
    (method === 'POST' && path === '/v1/public/eligibility-screen')
  );
}

// The published guideline tables round a monthly limit up to the next whole dollar.
function monthlyIncomeLimit(householdSize, percentOfPoverty) {
  const yearly =
    POVERTY_GUIDELINE_FIRST_PERSON +
    (householdSize - 1) * POVERTY_GUIDELINE_EACH_ADDITIONAL;
  return Math.ceil((yearly * percentOfPoverty) / 1200);
}

const money = dollars => `$${dollars.toLocaleString('en-US')}`;

function readHousehold(profile) {
  const amount = name => Math.round(Number(profile[name]) || 0);
  const count = (name, fallback) =>
    Number.isInteger(profile[name]) ? profile[name] : fallback;
  const earned = amount('monthlyEarnedIncome');
  const unearned = amount('monthlyUnearnedIncome');
  const age = count('applicantAge', 30);
  const ssi = Boolean(profile.ssiRecipient);
  const disabled = Boolean(profile.hasDisability) || ssi;
  return {
    size: count('householdSize', 1),
    age,
    earned,
    unearned,
    income: earned + unearned,
    resources: amount('countableResources'),
    dependentCare: amount('dependentCareExpenses'),
    medical: amount('medicalExpenses'),
    shelter: amount('shelterCosts'),
    minorChild: Boolean(profile.hasMinorChild),
    pregnant: Boolean(profile.isPregnant),
    disabled,
    ssi,
    olderOrDisabled: age >= 60 || disabled,
    separateMedicaidRules:
      age >= 65 || disabled || Boolean(profile.medicareEnrolled),
  };
}

const proved = result =>
  result?.status === 'sat' && result.uniqueness === 'unsat';
const UNPROVED = {
  outcome: 'manual_review_required',
  summary:
    'The rules engine could not prove one answer, so staff would review this.',
};

// One comparison, so plain code answers it. The solver takes about a second for each program on a small free host.
function incomeOnly(home, percent) {
  const limit = monthlyIncomeLimit(home.size, percent);
  const within = home.income <= limit;
  return {
    outcome: within ? 'eligible' : 'ineligible',
    summary: `Monthly income of ${money(home.income)} is ${within ? 'within' : 'over'} the ${money(limit)} limit for a household of ${home.size} (${percent}% of the federal poverty guideline).`,
  };
}

const EVALUATORS = {
  async SNAP(home, solver) {
    const resourceLimit = home.olderOrDisabled
      ? SNAP_RESOURCE_LIMIT_OLDER_OR_DISABLED
      : SNAP_RESOURCE_LIMIT;
    if (!home.ssi && home.resources > resourceLimit) {
      return {
        outcome: 'ineligible',
        summary: `Countable resources of ${money(home.resources)} are over the ${money(resourceLimit)} limit.`,
      };
    }
    const result = await solver({
      kind: 'snap_benefit',
      facts: {
        householdSize: home.size,
        earnedIncome: home.earned,
        unearnedIncome: home.unearned,
        dependentCare: home.dependentCare,
        medicalExpenses: home.medical,
        shelterCosts: home.shelter,
        hasElderlyOrDisabledMember: home.olderOrDisabled,
        categoricallyEligible: home.ssi && home.size === 1,
        initialMonth: false,
      },
      rules: SNAP_FIGURES_FY2027,
    });
    if (!proved(result)) return UNPROVED;
    const {outcome_code: code, benefit, net_income: net} = result.model;
    if (code === 0) {
      return {
        outcome: 'eligible',
        summary: `Estimated monthly benefit of ${money(benefit)}, based on net income of ${money(net)} after deductions.`,
        estimatedMonthlyAllotment: benefit,
        proved: true,
      };
    }
    const reasons = {
      1: `Monthly income of ${money(home.income)} before deductions is over the gross income limit.`,
      2: `Net income of ${money(net)} after deductions is over the net income limit.`,
    };
    return {
      outcome: 'ineligible',
      summary: reasons[code] || 'Net income leaves no monthly benefit.',
      proved: true,
    };
  },
  MEDICAID(home) {
    if (home.separateMedicaidRules) {
      return {
        outcome: 'additional_info_needed',
        summary:
          'Age 65 or older, a disability, SSI or Medicare uses different Medicaid rules, so staff would ask for more details.',
      };
    }
    return incomeOnly(home, 138);
  },
  WIC(home) {
    if (!home.pregnant && !home.minorChild) {
      return {
        outcome: 'ineligible',
        summary:
          'WIC is for people who are pregnant or recently were, infants, and children under 5.',
      };
    }
    const answer = incomeOnly(home, 185);
    if (answer.outcome !== 'eligible' || home.pregnant) return answer;
    return {
      ...answer,
      outcome: 'additional_info_needed',
      summary: `${answer.summary} Staff would ask whether a child is under 5.`,
    };
  },
  NSLP(home) {
    if (!home.minorChild) {
      return {
        outcome: 'ineligible',
        summary: 'School meals need a child in the household.',
      };
    }
    const free = incomeOnly(home, 130);
    if (free.outcome === 'eligible') {
      return {...free, summary: `Free meals. ${free.summary}`};
    }
    const reduced = incomeOnly(home, 185);
    return reduced.outcome === 'eligible'
      ? {...reduced, summary: `Reduced-price meals. ${reduced.summary}`}
      : reduced;
  },
  LIHEAP: home => incomeOnly(home, 150),
  LIFELINE: home => incomeOnly(home, 135),
};

const AUTHORITIES = {
  SNAP: '7 U.S.C. 2014; 7 CFR 273.8 to 273.10',
  MEDICAID: '42 CFR 435.119; 42 CFR 435.603(d)(4)',
  WIC: '42 U.S.C. 1786(d); 7 CFR 246.7',
  NSLP: '42 U.S.C. 1758(b); 7 CFR 245.3',
  LIHEAP: '42 U.S.C. 8624(b)(2)',
  LIFELINE: '47 CFR 54.409(a)(1)',
};

function demonstrationPrograms() {
  return PROGRAM_CODES.map(code => ({
    ...findProgram(code),
    authority: AUTHORITIES[code],
  }));
}

function chooseHouseholdAndPrograms(body, codes) {
  const profile = body?.profile;
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    return {error: 'Send the household answers.'};
  }
  const {jurisdictionCode = JURISDICTION_CODE, ...answers} = profile;
  if (jurisdictionCode !== JURISDICTION_CODE) {
    return {error: `This demonstration only covers ${JURISDICTION_NAME}.`};
  }
  const problems = validateProfileInput({...answers, jurisdictionCode: 'US'});
  if (problems.length) return {error: problems[0], details: problems};
  const programs = demonstrationPrograms();
  if (codes === undefined) return {home: readHousehold(answers), programs};
  if (!Array.isArray(codes) || !codes.length) {
    return {error: 'Choose at least one program.'};
  }
  const chosen = programs.filter(program => codes.includes(program.code));
  if (chosen.length !== new Set(codes).size) {
    return {error: 'Choose programs from this demonstration.'};
  }
  return {home: readHousehold(answers), programs: chosen};
}

async function screen(home, programs, solver) {
  const results = [];
  for (const program of programs) {
    const {proved: isProved = false, ...answer} = await EVALUATORS[
      program.code
    ](home, solver);
    results.push({
      programCode: program.code,
      programKey: program.key,
      label: program.label,
      fullName: program.fullName,
      agency: program.agency,
      category: program.category,
      authority: program.authority,
      rulePackageVersion: DEMONSTRATION_RULES_VERSION,
      pathway: 'demonstration',
      z3Verified: isProved,
      ...answer,
    });
  }
  return results;
}

const json = (status, body, headers) =>
  headers ? {status, body, headers} : {status, body};

// Kept in memory, so a busy visitor cannot fill or wake the database.
const countRequests = createPlatformHealthRateCheck();

export async function demonstrationRoutes(req, solver = runZ3) {
  if (!isDemonstrationRoute(req.method, req.path)) return null;
  if (req.method === 'GET') {
    const programs = demonstrationPrograms();
    return json(200, {
      success: true,
      rulePackageVersion: DEMONSTRATION_RULES_VERSION,
      sharedRulesRelease: null,
      instanceScope: DEMONSTRATION_SCOPE,
      programCount: programs.length,
      programs: programs.map(program => ({
        code: program.code,
        key: program.key,
        label: program.label,
        fullName: program.fullName,
        agency: program.agency,
        category: program.category,
        ruleEngine: program.ruleEngine,
        jurisdictionScope: 'US',
        authority: program.authority,
        agencyFactSchemas: [],
      })),
      agencyWideFactSchemas: [],
      jurisdictions: [
        {
          code: JURISDICTION_CODE,
          name: JURISDICTION_NAME,
          unitType: 'county',
          parentCode: null,
        },
      ],
      agencyAdminExclusions: [],
      vitaCertificationTiers: [],
    });
  }
  if ((await countRequests(null, `demonstration:${req.ip}`)) > 30) {
    return json(
      429,
      {
        success: false,
        error:
          'Too many requests from this address. Wait a minute and try again.',
        retryAfterSeconds: 60,
      },
      {'Retry-After': '60'},
    );
  }
  const {home, programs, error, details} = chooseHouseholdAndPrograms(
    req.body,
    req.body?.programCodes,
  );
  if (error) {
    return json(422, {success: false, error, ...(details ? {details} : {})});
  }
  const results = await screen(home, programs, solver);
  return json(200, {
    success: true,
    rulePackageVersion: DEMONSTRATION_RULES_VERSION,
    jurisdictionCode: JURISDICTION_CODE,
    evaluatedCount: results.length,
    eligibleCount: results.filter(r => r.outcome === 'eligible').length,
    actionNeededCount: results.filter(r =>
      ['additional_info_needed', 'manual_review_required'].includes(r.outcome),
    ).length,
    results,
  });
}
