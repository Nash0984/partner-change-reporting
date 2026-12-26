// Programs decided mainly by household income: CHIP, TANF, LIHEAP, WIC, child care, Summer EBT, Section 8, school meals
// and Lifeline. Several of these have no single national income limit, or let people in by another route such as
// receiving SNAP. For those, being over a limit sends the case to staff instead of denying it.
import {monthlyIncomeLimit} from './shared-rule-figures.js';

const CHIP_DISREGARD_PERCENT = 5;

const review = summary => ({outcome: 'manual_review_required', summary});
const ask = summary => ({outcome: 'additional_info_needed', summary});
const no = summary => ({outcome: 'ineligible', summary});

export const TWINS_COULD_FIT =
  'Income is over the limit counting one expected baby, and within it for twins (42 CFR 435.603(b)). Staff need to ask how many babies are expected.';

const NEEDS_A_CHILD = {
  TANF: 'TANF is for families with a child, and for people who are pregnant.',
  CCDF: 'Child care assistance is for families with a child under 13.',
  SEBT: 'Summer EBT is for school-age children.',
  NSLP: 'School meals are for children in school.',
};

const CALIFORNIA_CHIP_COUNTIES = {
  'San Francisco': '06075',
  'San Mateo': '06081',
  'Santa Clara': '06085',
};

// The highest percentage of poverty, with the disregard, that any program on file covers a pregnancy to. Null where the
// shared rules have no record, or a program has no limit on file.
export function highestPregnancyPercent(programs) {
  const percents = (programs ?? []).map(
    program => program.income_up_to_percent_with_disregard,
  );
  return percents.length > 0 && !percents.includes(null)
    ? Math.max(...percents)
    : null;
}

// CHIP for an adult who is pregnant. Only some jurisdictions have it, and most of those look at immigration status or
// other insurance, which the case does not hold.
function chipForPregnancy({figures, jurisdictionCode, percentLimit}) {
  const {pregnant, chipPregnant} = figures.medicaid(jurisdictionCode);
  const programs = figures.pregnancyPrograms(jurisdictionCode);
  const highest = highestPregnancyPercent(programs);
  if (chipPregnant === null && highest === null) {
    return {
      answer: review(
        `The rules on file have no CHIP for pregnant adults in ${jurisdictionCode}. Some jurisdictions cover a pregnancy through CHIP from conception (42 CFR 457.10), so staff need to check.`,
      ),
    };
  }
  if (chipPregnant === null) {
    return {
      limit: percentLimit(highest),
      basis: `${highest}% FPL in ${jurisdictionCode}, counting one expected baby`,
      within: review(
        `This may fit: ${programs.map(program => program.program_name).join('; ')}. Staff need to check immigration status and other insurance, which this case does not hold.`,
      ),
    };
  }
  const percent = chipPregnant + CHIP_DISREGARD_PERCENT;
  return {
    limit: percentLimit(percent),
    basis: `${percent}% FPL in ${jurisdictionCode}, counting one expected baby`,
    medicaidLimit: percentLimit(pregnant + CHIP_DISREGARD_PERCENT),
    medicaidGroup: 'Medicaid during pregnancy, so this person',
  };
}

function chip(request) {
  const {
    profile,
    figures,
    jurisdictionCode,
    percentLimit,
    californiaChipFacts,
  } = request;
  if (profile.applicantAge >= 19) {
    if (profile.isPregnant) return chipForPregnancy(request);
    return profile.hasMinorChild || profile.qualifyingChildren > 0
      ? {
          answer: ask(
            'CHIP is decided for each child by age. Run this for the child, not the parent.',
          ),
        }
      : {answer: no('CHIP is for children under 19.')};
  }
  const {
    children,
    chip: separate,
    chipUnderAge,
  } = figures.medicaid(jurisdictionCode);
  const age = profile.applicantAge;
  const medicaidPercent =
    (age < 1
      ? children.under1
      : age < 6
        ? children.age1To5
        : children.age6To18) + CHIP_DISREGARD_PERCENT;
  let percent =
    separate !== null && age < chipUnderAge
      ? separate + CHIP_DISREGARD_PERCENT
      : medicaidPercent;
  let within = null;
  if (jurisdictionCode.startsWith('US-CA') && separate !== null) {
    if (californiaChipFacts) {
      percent = figures.value('workbook.chip-income-limit.fpl-pct.ca', {
        age,
        county_fips:
          CALIFORNIA_CHIP_COUNTIES[californiaChipFacts.californiaCounty] || '',
        born_to_a_mother_in_the_medi_cal_access_program:
          californiaChipFacts.motherHadMediCalAccessProgram,
      });
    } else {
      percent = separate + CHIP_DISREGARD_PERCENT;
      within = ask(
        'Income is over California’s Medicaid limit for children and within its CHIP limit. That CHIP covers a child under 2 whose mother had the Medi-Cal Access Program, and a child under 19 in San Francisco, San Mateo or Santa Clara County. Record both facts under California CHIP coverage, then run this again.',
      );
    }
  }
  const hasSeparate = percent > medicaidPercent;
  if (!hasSeparate) {
    within = review(
      `${jurisdictionCode} covers this child through Medicaid, with no separate CHIP that fits. Income is within its limit, so run Medicaid instead.`,
    );
  }
  return {
    limit: percentLimit(percent),
    basis: `${percent}% FPL in ${jurisdictionCode}`,
    // A child whose income fits children's Medicaid gets Medicaid, not separate CHIP (42 CFR 457.310(b)(2)).
    medicaidLimit: hasSeparate ? percentLimit(medicaidPercent) : null,
    medicaidGroup: 'children’s Medicaid, so this child',
    within,
  };
}

// What one program needs: an answer that income cannot change, or a monthly limit and what being over it means.
function programRules(request) {
  const {prog, profile, figures, jurisdictionCode} = request;
  const size = profile.householdSize;
  const hasChild =
    profile.hasMinorChild ||
    profile.qualifyingChildren > 0 ||
    profile.applicantAge < 19;
  const percentLimit = percent =>
    monthlyIncomeLimit(figures.poverty(size, jurisdictionCode), percent);

  if (
    NEEDS_A_CHILD[prog.code] &&
    !hasChild &&
    !(prog.code === 'TANF' && profile.isPregnant)
  ) {
    return {answer: no(NEEDS_A_CHILD[prog.code])};
  }

  switch (prog.code) {
    case 'CHIP': {
      const limitWith = babies => percent =>
        figures.medicaidMonthlyLimit(
          figures.magiFamilySize(size, babies),
          jurisdictionCode,
          percent,
        );
      const rules = chip({
        ...request,
        percentLimit: limitWith(profile.isPregnant ? 1 : 0),
      });
      return {
        ...rules,
        // Two or more babies raise the limit again, and the case does not say how many are expected.
        ...(profile.isPregnant && !rules.answer
          ? {
              limitWithTwins: chip({...request, percentLimit: limitWith(2)})
                .limit,
            }
          : {}),
        alsoCheck:
          ' CHIP does not cover someone who has other health insurance (42 CFR 457.310(b)(2)), so staff need to confirm that.',
      };
    }
    case 'TANF':
      return {
        answer: review(
          'Each jurisdiction sets its own TANF income limits. There is no national one, so staff need to use this jurisdiction’s table.',
        ),
      };
    case 'CCDF':
      return {
        answer: review(
          'Each jurisdiction sets its own child care income limit, up to 85% of its median income (45 CFR 98.20(a)). Staff also need the child’s age and the parents’ work or school hours.',
        ),
      };
    case 'SECTION8':
      return {
        answer: review(
          'Section 8 limits are set for each area, usually half of the area’s median income (24 CFR 982.201(b)). Staff need to use the housing agency’s table.',
        ),
      };
    case 'LIHEAP':
      return {
        // An agency may set any limit from 110% of poverty up to the federal ceiling (42 U.S.C. 8624(b)(2)).
        limit: percentLimit(110),
        basis: '110% FPL, the lowest limit an agency may set',
        over: review(
          'Income is over 110% of the poverty guideline. Agencies may go up to the greater of 150% of poverty or 60% of median income, and may accept SNAP, SSI, TANF or some veterans benefits instead, so staff need to use this jurisdiction’s limit.',
        ),
      };
    case 'WIC': {
      const hasCategory = profile.isPregnant || profile.applicantAge < 5;
      return {
        // 7 CFR 246.7(d)(2)(vii) counts the expected baby.
        limit: figures.wicMonthlyLimit(
          size,
          jurisdictionCode,
          profile.isPregnant ? 1 : 0,
        ),
        basis: '185% FPL',
        within: hasCategory
          ? null
          : ask(
              'Income is within the WIC limit. WIC covers people who are pregnant, recently gave birth or are breastfeeding, and children under 5, so staff need to know who in the household that is.',
            ),
        over: ask(
          'Income is over the WIC limit. Someone who already gets Medicaid, SNAP or TANF meets the WIC income test anyway (7 CFR 246.7(d)(2)(vi)), so staff need to check for that.',
        ),
      };
    }
    case 'SEBT':
      return {
        limit: figures.schoolMealsMonthlyLimit(
          'reduced-price',
          size,
          jurisdictionCode,
        ),
        basis: '185% FPL',
        over: ask(
          'Income is over the Summer EBT limit. Children in SNAP, TANF or FDPIR households, and foster, homeless, migrant and runaway children, still qualify (7 CFR 292.6), so staff need to check for that.',
        ),
      };
    case 'NSLP':
      return {
        limit: figures.schoolMealsMonthlyLimit(
          'reduced-price',
          size,
          jurisdictionCode,
        ),
        freeLimit: figures.schoolMealsMonthlyLimit(
          'free',
          size,
          jurisdictionCode,
        ),
        basis: '185% FPL',
        over: ask(
          'Income is over the school meals limit. Children in SNAP, TANF or FDPIR households, foster, homeless, migrant, runaway and Head Start children, and every child at some schools, still get free meals (7 CFR 245.2, 245.9), so staff need to check for that.',
        ),
      };
    case 'LIFELINE': {
      const percent = figures.value(
        'workbook.program-parameters.lifeline.income-limit-fpl-pct.pct.us',
      );
      return {
        ...(profile.ssiRecipient
          ? {
              answer: {
                outcome: 'eligible',
                summary: 'Lifeline accepts SSI as proof (47 CFR 54.409(a)(2)).',
              },
            }
          : {}),
        limit: percentLimit(percent),
        basis: `${percent}% FPL`,
        over: ask(
          'Income is over the Lifeline limit. Someone in the household who gets SNAP, Medicaid, SSI, federal housing help or a veterans pension still qualifies (47 CFR 54.409(a)(2)), so staff need to check for that.',
        ),
      };
    }
    default:
      return {answer: review(`${prog.fullName} has no income rule here.`)};
  }
}

export async function decideByIncome(request) {
  const {prog, profile, totalMonthlyIncome, agencyFactsVerified, solver} =
    request;
  if (!agencyFactsVerified) {
    return {
      z3Result: null,
      ...ask(
        `Additional verified facts needed before determining ${prog.code}.`,
      ),
    };
  }
  const rules = programRules(request);
  if (rules.answer) return {z3Result: null, ...rules.answer};

  const z3Result = await solver({
    kind: 'income_limit',
    facts: {incomeDollars: totalMonthlyIncome},
    rules: {incomeLimitDollars: rules.limit},
  });
  const code = z3Result?.model?.outcome_code;
  if (z3Result?.status !== 'sat' || z3Result?.uniqueness !== 'unsat') {
    return {
      z3Result,
      ...review(
        `Z3 solver could not produce a unique proof for ${prog.code}; routed to staff review.`,
      ),
    };
  }
  if (code !== 0 && totalMonthlyIncome <= rules.limitWithTwins) {
    return {z3Result, ...ask(TWINS_COULD_FIT)};
  }
  if (code !== 0) {
    return {
      z3Result,
      ...(rules.over ||
        no(
          `Monthly income ($${totalMonthlyIncome}) exceeds the ${prog.code} limit of $${rules.limit} (${rules.basis}).`,
        )),
    };
  }
  if (
    rules.medicaidLimit !== null &&
    rules.medicaidLimit !== undefined &&
    totalMonthlyIncome <= rules.medicaidLimit
  ) {
    return {
      z3Result,
      ...review(
        `Monthly income of $${totalMonthlyIncome} is within the $${rules.medicaidLimit} limit for ${rules.medicaidGroup} belongs in Medicaid instead of CHIP.`,
      ),
    };
  }
  if (rules.within) return {z3Result, ...rules.within};
  const meals = rules.freeLimit
    ? totalMonthlyIncome <= rules.freeLimit
      ? ' Meals are free.'
      : ' Meals are at the reduced price.'
    : '';
  return {
    z3Result,
    outcome: 'eligible',
    summary: `${prog.fullName} eligible (Z3-proved): monthly income $${totalMonthlyIncome} is within the $${rules.limit} limit for a household of ${profile.householdSize} (${rules.basis}).${meals}${rules.alsoCheck ?? ''}`,
  };
}
