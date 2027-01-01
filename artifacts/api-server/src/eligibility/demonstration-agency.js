// The made-up agency that lets visitors try the public Apply page on a demonstration site.
//
// DEMONSTRATION_AGENCY=true turns it on, and only while no real agency is set (AGENCY_KEY). Alder Valley and its agency do
// not exist. Nothing a visitor enters is saved: these routes never touch the database, the page does not ask for a name,
// contact details or a signature, and its last step stays in the browser. Setting AGENCY_KEY instead would hide the
// platform owner's account on a site with one address, and a new database has no published rule packages, so every program
// would answer "manual review".
import {
  exampleCase,
  examplePartner,
} from '../partner-reporting/example-case.js';
import {createPlatformHealthRateCheck} from '../platform-health/routes.js';
import {validateProfileInput} from './ex-parte-engine.js';
import {hearingRights} from './notice-and-hearing-days.js';
import {findProgram} from './program-catalog.js';
import {
  MissingSharedFigure,
  SHARED_RULES_RELEASE,
  monthlyIncomeLimit,
  sharedFiguresOn,
} from './shared-rule-figures.js';
import {
  expeditedSnapService,
  farmWorkQuestionFigures,
} from './expedited-snap.js';
import {lookupTable} from './table-by-household-size.js';
import {runZ3} from './z3-engine.js';

const JURISDICTION_CODE = 'ALDER-VALLEY';
const JURISDICTION_NAME = 'Alder Valley Demonstration Area';
const PROGRAM_CODES = ['SNAP', 'MEDICAID', 'WIC', 'NSLP', 'LIHEAP', 'LIFELINE'];

export const DEMONSTRATION_SCOPE = Object.freeze({
  demonstration: true,
  agencyKey: 'alder-valley-demonstration',
  agencyName: 'Alder Valley Demonstration Benefits Agency',
  themeId: 'uswds',
  jurisdictionCode: JURISDICTION_CODE,
  jurisdictionName: JURISDICTION_NAME,
  enabledPrograms: PROGRAM_CODES,
  locked: true,
  lockedByEnv: true,
});

export const DEMONSTRATION_RULES_VERSION = `shared-rules-${SHARED_RULES_RELEASE.version}-${SHARED_RULES_RELEASE.commit.slice(0, 12)}`;

export function isDemonstrationAgencyOn(env = {}) {
  return env?.DEMONSTRATION_AGENCY === 'true' && !env?.AGENCY_KEY;
}

export function isDemonstrationRoute(method, path) {
  return (
    (method === 'GET' &&
      [
        '/v1/eligibility/programs',
        '/v1/public/example-case',
        '/v1/public/example-partner',
      ].includes(path)) ||
    (method === 'POST' && path === '/v1/public/eligibility-screen')
  );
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
    answers: profile,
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

const NO_FIGURES = {
  outcome: 'manual_review_required',
  summary:
    'The rules have no figures for today yet, so staff would review this.',
};

// One comparison, so plain code answers it. The solver takes about a second for each program on a small free host.
function incomeOnly(home, percent, figures, babiesExpected = 0) {
  const size = home.size + babiesExpected;
  const limit = monthlyIncomeLimit(figures.poverty(size), percent);
  const within = home.income <= limit;
  return {
    outcome: within ? 'eligible' : 'ineligible',
    summary: `Monthly income of ${money(home.income)} is ${within ? 'within' : 'over'} the ${money(limit)} limit for a household of ${size}${babiesExpected ? ', counting the expected baby' : ''} (${percent}% of the ${figures.povertyGuidelineYear()} federal poverty guideline).`,
  };
}

const EVALUATORS = {
  async SNAP(home, figures, solver) {
    const rules = figures.snap();
    const resourceLimit = home.olderOrDisabled
      ? rules.resourceLimitElderlyDisabled
      : rules.resourceLimitStandard;
    const onlySsi = home.ssi && home.size === 1;
    if (!onlySsi && home.resources > resourceLimit) {
      return {
        outcome: 'ineligible',
        summary: `Money and savings of ${money(home.resources)} are over the ${money(resourceLimit)} limit.`,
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
        categoricallyEligible: onlySsi,
        initialMonth: false,
      },
      rules,
    });
    if (!proved(result)) return UNPROVED;
    const {outcome_code: code, benefit, net_income: net} = result.model;
    const people = `a household of ${home.size}`;
    const before = money(lookupTable(rules.grossMonthlyIncomeLimit, home.size));
    const after = money(lookupTable(rules.netMonthlyIncomeLimit, home.size));
    const counted = `After deductions, ${net ? money(net) : 'none'} of the ${money(home.income)} monthly income counts`;
    if (code === 0) {
      // Someone who gets SSI has no income limit, and a household with an older or disabled member has only the limit
      // after deductions (7 CFR 273.2(j)(2), 273.9(a)).
      const why = onlySsi
        ? `A person who gets SSI has no SNAP income limit. ${counted}.`
        : home.olderOrDisabled
          ? `${counted}. That is within the ${after} limit for ${people} with someone who is 60 or older or has a disability.`
          : `Monthly income of ${money(home.income)} is within the ${before} limit for ${people}. ${counted}.`;
      return {
        outcome: 'eligible',
        summary: why,
        estimatedMonthlyAllotment: benefit,
        proved: true,
      };
    }
    const reasons = {
      1: `Monthly income of ${money(home.income)} is over the ${before} limit for ${people}.`,
      2: `${counted}. That is over the ${after} limit for ${people}.`,
    };
    return {
      outcome: 'ineligible',
      summary:
        reasons[code] || `${counted}. At that income there is no benefit.`,
      proved: true,
    };
  },
  MEDICAID(home, figures) {
    if (home.separateMedicaidRules) {
      return {
        outcome: 'additional_info_needed',
        summary:
          'Age 65 or older, a disability, SSI or Medicare uses different Medicaid rules, so staff would ask for more details.',
      };
    }
    // Medicaid and WIC count an expected baby (42 CFR 435.603(b); 7 CFR 246.7(d)(2)(vii)).
    return incomeOnly(home, 138, figures, home.pregnant ? 1 : 0);
  },
  WIC(home, figures) {
    if (!home.pregnant && !home.minorChild) {
      return {
        outcome: 'ineligible',
        summary:
          'WIC is for people who are pregnant or recently were, infants, and children under 5.',
      };
    }
    const answer = incomeOnly(home, 185, figures, home.pregnant ? 1 : 0);
    if (answer.outcome !== 'eligible' || home.pregnant) return answer;
    return {
      ...answer,
      outcome: 'additional_info_needed',
      summary: `${answer.summary} Staff would ask whether a child is under 5.`,
    };
  },
  NSLP(home, figures) {
    if (!home.minorChild) {
      return {
        outcome: 'ineligible',
        summary: 'School meals need a child in the household.',
      };
    }
    const free = incomeOnly(home, 130, figures);
    if (free.outcome === 'eligible') {
      return {...free, summary: `Free meals. ${free.summary}`};
    }
    const reduced = incomeOnly(home, 185, figures);
    return reduced.outcome === 'eligible'
      ? {...reduced, summary: `Reduced-price meals. ${reduced.summary}`}
      : reduced;
  },
  LIHEAP: (home, figures) => incomeOnly(home, 150, figures),
  LIFELINE: (home, figures) => incomeOnly(home, 135, figures),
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

const today = () => new Date().toISOString().slice(0, 10);

async function answerFor(program, home, solver) {
  const figures = sharedFiguresOn(today());
  try {
    return await EVALUATORS[program.code](home, figures, solver);
  } catch (error) {
    if (error instanceof MissingSharedFigure) return NO_FIGURES;
    throw error;
  }
}

async function screen(home, programs, solver) {
  const results = [];
  for (const program of programs) {
    const {proved: isProved = false, ...answer} = await answerFor(
      program,
      home,
      solver,
    );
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
      ...(program.code === 'SNAP'
        ? expeditedSnapService(home.answers, today())
        : {}),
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
  if (req.path === '/v1/public/example-case') return json(200, exampleCase());
  if (req.path === '/v1/public/example-partner')
    return json(200, examplePartner());
  if (req.method === 'GET') {
    const programs = demonstrationPrograms();
    return json(200, {
      success: true,
      rulePackageVersion: DEMONSTRATION_RULES_VERSION,
      sharedRulesRelease: null,
      instanceScope: DEMONSTRATION_SCOPE,
      farmWorkQuestion: farmWorkQuestionFigures(today()),
      hearingRights: hearingRights(),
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
