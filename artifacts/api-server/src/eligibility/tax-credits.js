// Federal tax credits, and the earned income credits jurisdictions add to the federal one. Limits come from the shared
// rules for the tax year. A credit that turns on facts the case does not hold, such as filing status or tuition paid, asks
// for them instead of guessing.
import {
  findVerifiedStructuredFact,
  getAgencyFactSchemas,
} from './agency-fact-schemas.js';
import {MissingSharedFigure, sharedFiguresOn} from './shared-rule-figures.js';

const proved = result =>
  result?.status === 'sat' && result?.uniqueness === 'unsat';
const ask = summary => ({outcome: 'additional_info_needed', summary});
const no = summary => ({outcome: 'ineligible', summary});
const money = dollars => `$${dollars.toLocaleString('en-US')}`;

const EXPENSE_CREDITS = {
  CDCC: 'what was paid for care, and for whom, so a parent could work or look for work',
  TAX_DEPENDENT_CARE:
    'what was paid for care, and for whom, so a parent could work or look for work',
  AOTC: 'tuition and fees paid for each student in the first four years of college',
  TAX_AOC:
    'tuition and fees paid for each student in the first four years of college',
  TAX_LLC: 'tuition and fees paid for each student',
  TAX_SAVERS_CREDIT:
    'what was put into a retirement account, and filing status',
};
// The shared rule on the Social Security numbers each education credit needs on the return, from tax year 2026.
const AMERICAN_OPPORTUNITY =
  'drive.fact-register.american-opportunity-credit-identification-rule.us';
const EDUCATION_CREDITS = {
  AOTC: AMERICAN_OPPORTUNITY,
  TAX_AOC: AMERICAN_OPPORTUNITY,
  TAX_LLC: 'federal.lifetime-learning-credit.identification-rule',
};

// The tax year the case falls in, or the year before while the shared rules have no figures for the new one yet.
function figuresForTaxYear(effectiveDate, id) {
  const year = Number(effectiveDate.slice(0, 4));
  for (const taxYear of [year, year - 1]) {
    const figures = sharedFiguresOn(`${taxYear}-12-31`);
    if (figures.has(id)) return {figures, taxYear};
  }
  throw new MissingSharedFigure(`The shared rules have no ${id} for ${year}.`);
}

export async function decideTaxCredit({
  prog,
  profile,
  effectiveMonthlyEarned,
  totalMonthlyIncome,
  effectiveDate,
  agencyFactsVerified,
  solver,
  rulesRead,
}) {
  if (!agencyFactsVerified) {
    return {
      z3Result: null,
      ...ask(
        `Verified eligibility facts are incomplete or conflicting for ${prog.code}; staff review is required.`,
      ),
    };
  }
  const income = totalMonthlyIncome * 12;
  const earned = Math.round(effectiveMonthlyEarned) * 12;
  const children = Math.max(0, profile.qualifyingChildren);

  if (EXPENSE_CREDITS[prog.code]) {
    let numbersNeeded = '';
    const numbersRule = EDUCATION_CREDITS[prog.code];
    if (numbersRule) {
      const id = 'federal.income-tax.education-credit-phaseout';
      const {figures, taxYear} = figuresForTaxYear(effectiveDate, id);
      const highest = figures.value(id).phaseOutEndCents.joint / 100;
      figures.rulesRead.forEach(rule => rulesRead.add(rule));
      if (income >= highest) {
        return {
          z3Result: null,
          ...no(
            `Annual income of ${money(income)} is over the highest ${taxYear} limit for this credit, ${money(highest)} on a joint return.`,
          ),
        };
      }
      const year = effectiveDate.slice(0, 4);
      const inTaxYear = sharedFiguresOn(`${year}-12-31`);
      if (inTaxYear.has(numbersRule)) {
        numbersNeeded = ` The ${year} return also has to show this: ${inTaxYear.value(numbersRule)}`;
        rulesRead.add(numbersRule);
      }
    }
    return {
      z3Result: null,
      ...ask(
        `${prog.fullName} depends on ${EXPENSE_CREDITS[prog.code]}. Staff need those from the tax return.${numbersNeeded}`,
      ),
    };
  }

  const isEitc = prog.code === 'EITC';
  const id = isEitc
    ? 'federal.eitc.agi-limit.joint'
    : 'federal.income-tax.ctc-parameters';
  const {figures, taxYear} = figuresForTaxYear(effectiveDate, id);
  let limits;
  if (isEitc) {
    const {single, joint, investmentIncome} = figures.eitc();
    const row = Math.min(children, 3);
    limits = {
      single: Math.floor(single[row]),
      joint: Math.floor(joint[row]),
      investmentIncome,
    };
  } else {
    // The credit shrinks by $50 for each $1,000, or part of it, over the threshold. This is the last income that leaves
    // some credit.
    const {perChild, phaseoutStart, phaseoutIncrement, reductionPerIncrement} =
      figures.value(id);
    const room =
      (Math.ceil((perChild * Math.max(1, children)) / reductionPerIncrement) -
        1) *
      phaseoutIncrement;
    limits = {
      single: phaseoutStart.other + room,
      joint: phaseoutStart.joint + room,
      investmentIncome: 0,
      earnedFloor: figures.dollars(
        'register.actc-earned-income-floor-cents.default.us',
      ),
    };
  }
  figures.rulesRead.forEach(rule => rulesRead.add(rule));

  const z3Result = await solver({
    kind: 'tax_credit',
    facts: {
      annualAgiDollars: income,
      annualEarnedDollars: earned,
      annualInvestmentDollars: Math.round(profile.investmentIncomeAnnual),
      qualifyingChildren: children,
      ssnVerified: profile.ssnVerified,
    },
    rules: {
      // EITC income has to be under the published limit, where the credit reaches zero.
      singleIncomeLimitDollars: limits.single - (isEitc ? 1 : 0),
      jointIncomeLimitDollars: limits.joint - (isEitc ? 1 : 0),
      investmentIncomeLimitDollars: limits.investmentIncome,
      requiresQualifyingChild: !isEitc,
      requiresEarnedIncome: isEitc,
    },
  });
  if (!proved(z3Result)) {
    return {
      z3Result,
      outcome: 'manual_review_required',
      summary: `Z3 solver could not produce a unique proof for ${prog.code}; routed to staff review.`,
    };
  }
  const answers = {
    1: ask(
      `${prog.fullName} needs a Social Security number that is valid for work. Staff need to verify it.`,
    ),
    2: no(
      `Annual income of ${money(income)} is over the highest ${taxYear} limit for ${prog.code}, ${money(limits.joint)} on a joint return.`,
    ),
    3: no(
      `Annual investment income of ${money(Math.round(profile.investmentIncomeAnnual))} is over the ${taxYear} ${prog.code} limit of ${money(limits.investmentIncome)}.`,
    ),
    4: no(`${prog.fullName} requires at least one qualifying child.`),
    5: no(`${prog.fullName} requires earned income.`),
    6: ask(
      `Annual income of ${money(income)} is within the ${taxYear} ${prog.code} limit on a joint return (${money(limits.joint)}) but over it on any other (${money(limits.single)}). Staff need the filing status.`,
    ),
  };
  const code = z3Result.model.outcome_code;
  if (code !== 0) return {z3Result, ...answers[code]};
  // 26 U.S.C. 32(c)(1)(A)(ii): with no child, the filer or spouse has to be 25 to 64.
  if (
    isEitc &&
    children === 0 &&
    (profile.applicantAge < 25 || profile.applicantAge > 64)
  ) {
    return {
      z3Result,
      ...(profile.householdSize === 1
        ? no('Without a qualifying child, EITC is for people aged 25 to 64.')
        : ask(
            'Without a qualifying child, the filer or a spouse on a joint return has to be aged 25 to 64. Staff need the spouse’s age, if there is one.',
          )),
    };
  }
  // The refundable part starts above this much in earnings, and there is little tax to lower at that income.
  if (!isEitc && earned <= limits.earnedFloor) {
    return {
      z3Result,
      ...ask(
        `Income is within the Child Tax Credit limit. With earnings of ${money(limits.earnedFloor)} or less, the credit only lowers tax that is owed, so staff need the tax return.`,
      ),
    };
  }
  return {
    z3Result,
    outcome: 'eligible',
    summary: `${prog.fullName} eligible (Z3-proved): annual income of ${money(income)} is within the ${taxYear} limit of ${money(limits.single)}.`,
  };
}

export async function decideStateEitc({
  prog,
  relevantAgencyFacts,
  jurisdictionCode,
  missingInformation,
  conflictingOrStale,
  solver,
  rulesRead,
}) {
  const controllingAuthority = prog.authority;
  const [schema] = getAgencyFactSchemas(prog.code);
  const source = findVerifiedStructuredFact(
    relevantAgencyFacts,
    schema.factCode,
    schema.fields,
  );
  let conflicting = conflictingOrStale;
  if (source.conflicting) {
    conflicting = true;
    if (
      !missingInformation.some(
        item => item.item === schema.factCode && item.reason === 'conflicting',
      )
    ) {
      missingInformation.push({
        item: schema.factCode,
        reason: 'conflicting',
        detail: `Multiple verified ${prog.code} records contain different eligibility values; staff review is required.`,
      });
    }
  }
  const {taxYear, qualifyingChildren: children = 0} = source.value;
  if (!source.found || !source.complete) {
    missingInformation.push({
      item: 'state_eitc_tax_return',
      reason: 'missing',
      detail: `A verified state EITC tax return record is required for ${prog.code}.`,
    });
  }
  const ready =
    source.complete && !conflicting && missingInformation.length === 0;
  const isCalifornia = prog.code === 'CA_CALEITC';
  const state = prog.code.slice(0, 2).toLowerCase();

  let rules = {};
  if (ready) {
    const figures = sharedFiguresOn(`${taxYear}-12-31`);
    if (isCalifornia) {
      const {incomeLimit, maximumCredit} = figures.calEitc(children);
      rules = {incomeLimitDollars: incomeLimit, maximumCredit};
    } else {
      const {single, joint} = figures.eitc();
      const table = source.value.marriedFilingJointly ? joint : single;
      const {ratePercent, refundable} = figures.stateEitc(state);
      if (!refundable) {
        throw new MissingSharedFigure(
          `${prog.code} is not refundable, which this portal has no rule for.`,
        );
      }
      rules = {
        incomeLimitDollars: Math.floor(table[Math.min(children, 3)]),
        ratePercent,
      };
    }
    figures.rulesRead.forEach(rule => rulesRead.add(rule));
    // The district pays workers without children its own credit, worked out on its own worksheet.
    if (prog.code === 'DC_EITC' && children === 0) {
      const limit = figures.dollars('dc.eitc.childless-income-limit');
      if (source.value.annualAgiCents <= limit * 100) {
        const ownCredit = 'state-eitc.credit-without-a-qualifying-child.dc';
        const amount = figures.has(ownCredit)
          ? figures.value(ownCredit, {
              earned_income: source.value.annualEarnedIncomeCents,
              federal_adjusted_gross_income: source.value.annualAgiCents,
            })
          : null;
        figures.rulesRead.forEach(rule => rulesRead.add(rule));
        return {
          z3Result: null,
          controllingAuthority,
          outcome: 'manual_review_required',
          summary: `The district works out this credit for workers without children on its own worksheet, up to ${money(limit)} of income. Staff need to use the ${taxYear} D-40 booklet.${amount === null ? '' : ` The worksheet comes to about $${(amount / 100).toFixed(2)} for a worker aged 25 to 64.`}`,
        };
      }
      rules.incomeLimitDollars = limit;
    }
  }

  const z3Result = await solver({
    kind: 'state_eitc',
    facts: {
      jurisdictionCode,
      agencyFactsVerified: ready,
      conflictingOrStale: conflicting,
      annualEarnedIncomeCents: source.value.annualEarnedIncomeCents,
      annualAgiCents: source.value.annualAgiCents,
      federalEitcCents: source.value.federalEitcCents,
      federalEitcEligible: isCalifornia || source.value.federalEitcEligible,
    },
    rules: {
      incomeLimitCents:
        (rules.incomeLimitDollars ?? 0) * 100 - (isCalifornia ? 0 : 1),
      ratePercent: rules.ratePercent ?? 0,
      followsFederalCredit: !isCalifornia,
      jurisdictionScope: prog.jurisdictionScope,
    },
  });
  const answer = result => ({z3Result, controllingAuthority, ...result});
  if (!proved(z3Result)) {
    return answer({
      outcome: 'manual_review_required',
      summary: `Z3 could not prove one state EITC result for ${prog.code}; routed to staff review.`,
    });
  }
  const code = z3Result.model.outcome_code;
  if (code === 3) {
    return answer(
      ask(`A verified tax return is required before determining ${prog.code}.`),
    );
  }
  if (code === 0) {
    return answer({
      outcome: 'eligible',
      summary: isCalifornia
        ? `${prog.fullName} eligible (Z3-proved): up to ${money(rules.maximumCredit)} for ${taxYear}. The amount comes from the FTB 3514 table, which also has an investment income limit.`
        : `${prog.fullName} eligible (Z3-proved): state credit $${(z3Result.model.state_credit_cents / 100).toFixed(2)}, ${rules.ratePercent}% of the ${taxYear} federal credit.`,
    });
  }
  // New Mexico also pays workers aged 18 to 24 without children, and people who file with an ITIN.
  if (
    prog.code === 'NM_EITC' &&
    !source.value.federalEitcEligible &&
    source.value.annualEarnedIncomeCents > 0 &&
    source.value.annualAgiCents <= rules.incomeLimitDollars * 100
  ) {
    return answer(
      ask(
        'New Mexico pays this credit to some people who cannot get the federal one: workers aged 18 to 24 without children, and people who file with an ITIN. Staff need to check for both.',
      ),
    );
  }
  return answer(
    no(
      `${prog.fullName} does not meet its earned-income tax credit requirements.`,
    ),
  );
}
