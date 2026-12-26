// The questions on the Apply pages: which ones a visitor sees, in what order, and what is sent to the rules.
//
// A question shows only when a program in the check reads its answer. A question that is not shown is sent as the same
// value the older one-page form sent when it was left alone, so the rules give the same result either way. The tests in
// api-server/test/apply-questions.test.js prove that against the real rules.
import type {ApplicationProfile, FarmWork, UtilityBill} from './api.ts';

export type QuestionId =
  | 'place'
  | 'people'
  | 'age'
  | 'children'
  | 'tax-children'
  | 'pregnant'
  | 'health'
  | 'pay'
  | 'other-money'
  | 'savings'
  | 'rent'
  | 'bills'
  | 'farm-work'
  | 'philadelphia';

export type SectionId = 'household' | 'money' | 'home' | 'local' | 'check';

export type HealthAnswer = 'disability' | 'medicare' | 'ssi';
export type YesNo = 'yes' | 'no';

export type ApplyAnswers = {
  jurisdictionCode: string;
  householdSize: string;
  applicantAge: string;
  children: YesNo | null;
  taxChildren: string;
  pregnant: YesNo | null;
  /** Null until answered. An empty list means none of them. */
  health: HealthAnswer[] | null;
  monthlyEarnedIncome: string;
  monthlyUnearnedIncome: string;
  countableResources: string;
  rentOrMortgage: string;
  /** Null until answered or when the visitor is not sure. An empty list means none of them. */
  utilityBills: UtilityBill[] | null;
  billsNotSure: boolean;
  utilityCosts: string;
  farmWork: FarmWork | null;
  farmWorkNotSure: boolean;
  philadelphiaResident: YesNo | null;
  ownerOccupied: YesNo | null;
  philadelphiaBusiness: YesNo | null;
  businessGrossReceiptsAnnual: string;
};

export const NO_ANSWERS: ApplyAnswers = {
  jurisdictionCode: '',
  householdSize: '',
  applicantAge: '',
  children: null,
  taxChildren: '',
  pregnant: null,
  health: null,
  monthlyEarnedIncome: '',
  monthlyUnearnedIncome: '',
  countableResources: '',
  rentOrMortgage: '',
  utilityBills: null,
  billsNotSure: false,
  utilityCosts: '',
  farmWork: null,
  farmWorkNotSure: false,
  philadelphiaResident: null,
  ownerOccupied: null,
  philadelphiaBusiness: null,
  businessGrossReceiptsAnnual: '',
};

export type CheckedProgram = {
  code: string;
  ruleEngine: string;
  jurisdictionScope: string;
};

export type ApplyContext = {
  /** The programs this visit checks: one program, or every program offered where the visitor lives. */
  programs: readonly CheckedProgram[];
  oneProgram: boolean;
  demonstration: boolean;
  /** True when the visitor has to say where they live because the site serves more than one place. */
  asksPlace: boolean;
};

export type AnswerProblem = {field: string; message: string};

const PHILADELPHIA = 'US-PA-PHL';

// What each program in the demonstration reads, from its evaluators in demonstration-agency.js.
const DEMONSTRATION_READS: Record<string, readonly QuestionId[]> = {
  SNAP: ['age', 'health', 'savings', 'rent', 'bills', 'farm-work'],
  MEDICAID: ['age', 'pregnant', 'health'],
  WIC: ['children', 'pregnant'],
  NSLP: ['children'],
  LIHEAP: [],
  LIFELINE: [],
};

const ORDER: readonly {id: QuestionId; section: SectionId}[] = [
  {id: 'place', section: 'household'},
  {id: 'people', section: 'household'},
  {id: 'age', section: 'household'},
  {id: 'children', section: 'household'},
  {id: 'tax-children', section: 'household'},
  {id: 'pregnant', section: 'household'},
  {id: 'health', section: 'household'},
  {id: 'pay', section: 'money'},
  {id: 'other-money', section: 'money'},
  {id: 'savings', section: 'money'},
  {id: 'rent', section: 'home'},
  {id: 'bills', section: 'home'},
  {id: 'farm-work', section: 'home'},
  {id: 'philadelphia', section: 'local'},
];

// Each program counts a household its own way: SNAP by who buys and cooks food together, plus spouses and children who
// always count (7 CFR 273.1(a), (b)(1)); Medicaid by the tax return (42 CFR 435.603(f)); WIC (7 CFR 246.2), school
// meals (7 CFR 245.2), LIHEAP (42 U.S.C. 8622(5)) and Lifeline (47 CFR 54.400(h)) by who shares money and bills.
const FOOD =
  'Count yourself and the people you live with and buy and cook food with. Always count your spouse and children who live with you. Do not count roommates who buy their own food.';
const TAXES =
  'Count yourself, your spouse and your children who live with you, and anyone else you claim on your taxes. Do not count roommates.';
const SHARED_MONEY =
  'Count yourself and the people you live with who share money and bills with you. Do not count roommates who pay their own way.';
const WHO_TO_COUNT: Record<string, string> = {
  SNAP: FOOD,
  MEDICAID: TAXES,
  CHIP: TAXES,
  WIC: SHARED_MONEY,
  NSLP: SHARED_MONEY,
  LIHEAP: SHARED_MONEY,
  LIFELINE: SHARED_MONEY,
};

/** Who belongs in the number of people, in the words of the program being checked. */
export function whoToCount(context: ApplyContext): string {
  const only = context.oneProgram ? context.programs[0]?.code : undefined;
  if (only) return WHO_TO_COUNT[only] ?? SHARED_MONEY;
  return `${FOOD} Some programs count a little differently, so staff check who counts for each one.`;
}

function questionsForPrograms(
  context: ApplyContext,
  jurisdictionCode: string,
): Set<QuestionId> {
  const ids = new Set<QuestionId>();
  if (context.asksPlace) ids.add('place');
  if (context.demonstration) {
    for (const id of ['people', 'pay', 'other-money'] as const) ids.add(id);
    for (const program of context.programs) {
      for (const id of DEMONSTRATION_READS[program.code] ?? []) ids.add(id);
    }
    return ids;
  }
  const engine = context.oneProgram ? context.programs[0]?.ruleEngine : null;
  const noIncomeTest =
    engine === 'z3_phl_city_id' || engine === 'z3_phl_homestead';
  const businessOnly = engine === 'z3_phl_birt_exempt';
  if (!businessOnly) {
    ids.add('people');
    ids.add('age');
  }
  if (!businessOnly && !noIncomeTest) {
    for (const id of [
      'children',
      'tax-children',
      'pregnant',
      'health',
      'pay',
      'other-money',
    ] as const) {
      ids.add(id);
    }
    if (
      !engine ||
      engine === 'z3_medicaid' ||
      engine === 'z3_ssi' ||
      engine === 'z3_snap'
    ) {
      ids.add('savings');
    }
    if (context.programs.some(program => program.ruleEngine === 'z3_snap')) {
      ids.add('rent');
      ids.add('bills');
      ids.add('farm-work');
    }
  }
  if (
    jurisdictionCode === PHILADELPHIA &&
    context.programs.some(program => program.jurisdictionScope === PHILADELPHIA)
  ) {
    ids.add('philadelphia');
  }
  return ids;
}

/** One adult who lives alone has no child at home, so that question would be a waste of their time. */
function isAdultAlone(answers: ApplyAnswers): boolean {
  return (
    wholeNumber(answers.householdSize) === 1 &&
    (wholeNumber(answers.applicantAge) ?? 0) >= 18
  );
}

export function questionsFor(
  context: ApplyContext,
  answers: ApplyAnswers,
): QuestionId[] {
  const ids = questionsForPrograms(context, answers.jurisdictionCode);
  if (ids.has('age') && isAdultAlone(answers)) ids.delete('children');
  return ORDER.filter(({id}) => ids.has(id)).map(({id}) => id);
}

export function sectionOf(question: QuestionId | 'check'): SectionId {
  return ORDER.find(({id}) => id === question)?.section ?? 'check';
}

/** The sections in the progress bar. They depend on the programs, never on the answers, so the count does not move. */
export function sectionsFor(
  context: ApplyContext,
  jurisdictionCode: string,
): SectionId[] {
  const ids = questionsForPrograms(context, jurisdictionCode);
  const sections = ORDER.filter(({id}) => ids.has(id)).map(
    ({section}) => section,
  );
  return [...new Set(sections), 'check'];
}

function plainNumber(raw: string): number | null {
  const text = raw.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(text)) return null;
  return Number(text);
}

function wholeNumber(raw: string): number | null {
  const value = plainNumber(raw);
  return value !== null && Number.isInteger(value) ? value : null;
}

const paysBills = (bills: UtilityBill[] | null) =>
  Boolean(bills?.some(bill => bill !== 'energy_assistance'));

function amountProblem(
  field: string,
  raw: string,
  what: string,
): AnswerProblem[] {
  if (!raw.trim()) {
    return [{field, message: `Enter ${what}. If it is nothing, enter 0.`}];
  }
  return plainNumber(raw) === null
    ? [{field, message: `Enter ${what} as a number, such as 1200.`}]
    : [];
}

/** What is wrong with the answer to one question, in words that say how to fix it. Empty when the answer is fine. */
export function problemsWith(
  question: QuestionId,
  answers: ApplyAnswers,
): AnswerProblem[] {
  switch (question) {
    case 'place':
      return answers.jurisdictionCode
        ? []
        : [{field: 'jurisdictionCode', message: 'Choose where you live.'}];
    case 'people': {
      const people = wholeNumber(answers.householdSize);
      return people !== null && people >= 1 && people <= 20
        ? []
        : [
            {
              field: 'householdSize',
              message: 'Enter the number of people, from 1 to 20.',
            },
          ];
    }
    case 'age': {
      const age = wholeNumber(answers.applicantAge);
      return age !== null && age <= 130
        ? []
        : [
            {
              field: 'applicantAge',
              message: 'Enter your age in years, such as 42.',
            },
          ];
    }
    case 'children':
      return answers.children
        ? []
        : [
            {
              field: 'children',
              message: 'Choose yes or no.',
            },
          ];
    case 'tax-children': {
      const children = wholeNumber(answers.taxChildren);
      return children !== null && children <= 20
        ? []
        : [
            {
              field: 'taxChildren',
              message: 'Enter the number of children, from 0 to 20.',
            },
          ];
    }
    case 'pregnant':
      return answers.pregnant
        ? []
        : [{field: 'pregnant', message: 'Choose yes or no.'}];
    case 'health':
      return answers.health
        ? []
        : [
            {
              field: 'health',
              message: 'Choose all that apply, or choose none of these.',
            },
          ];
    case 'pay':
      return amountProblem(
        'monthlyEarnedIncome',
        answers.monthlyEarnedIncome,
        'the pay your household gets in a month',
      );
    case 'other-money':
      return amountProblem(
        'monthlyUnearnedIncome',
        answers.monthlyUnearnedIncome,
        'the other money your household gets in a month',
      );
    case 'savings':
      return amountProblem(
        'countableResources',
        answers.countableResources,
        'how much money your household has',
      );
    case 'rent':
      return amountProblem(
        'rentOrMortgage',
        answers.rentOrMortgage,
        'your rent or mortgage for a month',
      );
    case 'bills':
      if (!answers.utilityBills && !answers.billsNotSure) {
        return [
          {
            field: 'utilityBills',
            message:
              'Choose the bills you pay, or choose none of these or not sure.',
          },
        ];
      }
      return paysBills(answers.utilityBills)
        ? amountProblem(
            'utilityCosts',
            answers.utilityCosts,
            'what you pay for those bills in a month',
          )
        : [];
    case 'farm-work':
      return answers.farmWork || answers.farmWorkNotSure
        ? []
        : [{field: 'farmWork', message: 'Choose one answer.'}];
    case 'philadelphia':
      return answers.businessGrossReceiptsAnnual.trim() &&
        plainNumber(answers.businessGrossReceiptsAnnual) === null
        ? [
            {
              field: 'businessGrossReceiptsAnnual',
              message: 'Enter the amount as a number, such as 50000.',
            },
          ]
        : [];
  }
}

/** The first question that still needs an answer, or null when the visitor can check their answers. */
export function firstUnanswered(
  context: ApplyContext,
  answers: ApplyAnswers,
): QuestionId | null {
  return (
    questionsFor(context, answers).find(
      id => problemsWith(id, answers).length > 0,
    ) ?? null
  );
}

const yesNo = (answer: YesNo | null) =>
  answer === null ? null : answer === 'yes';

/** The household facts the rules read. Questions that were not asked send what the older form sent when left alone. */
export function profileFrom(
  context: ApplyContext,
  answers: ApplyAnswers,
): ApplicationProfile {
  const asked = new Set(questionsFor(context, answers));
  const amount = (id: QuestionId, raw: string) =>
    asked.has(id) ? (plainNumber(raw) ?? 0) : 0;
  const has = (answer: HealthAnswer) =>
    asked.has('health') && Boolean(answers.health?.includes(answer));
  const utilityCosts =
    asked.has('bills') && paysBills(answers.utilityBills)
      ? (plainNumber(answers.utilityCosts) ?? 0)
      : 0;
  const local = asked.has('philadelphia');
  return {
    jurisdictionCode: answers.jurisdictionCode,
    pathway: 'magi',
    medicaidCategory: 'adult_expansion',
    householdSize: asked.has('people')
      ? (wholeNumber(answers.householdSize) ?? 1)
      : 1,
    applicantAge: asked.has('age')
      ? (wholeNumber(answers.applicantAge) ?? 30)
      : 30,
    qualifyingChildren: asked.has('tax-children')
      ? (wholeNumber(answers.taxChildren) ?? 0)
      : 0,
    monthlyEarnedIncome: amount('pay', answers.monthlyEarnedIncome),
    monthlyUnearnedIncome: amount('other-money', answers.monthlyUnearnedIncome),
    countableResources: amount('savings', answers.countableResources),
    dependentCareExpenses: 0,
    medicalExpenses: 0,
    shelterCosts: amount('rent', answers.rentOrMortgage) + utilityCosts,
    utilityCosts,
    utilityBills: asked.has('bills') ? answers.utilityBills : null,
    farmWork: asked.has('farm-work') ? answers.farmWork : null,
    investmentIncomeAnnual: 0,
    hasMinorChild: asked.has('children') && answers.children === 'yes',
    isPregnant: asked.has('pregnant') && answers.pregnant === 'yes',
    hasDisability: has('disability'),
    medicareEnrolled: has('medicare'),
    ssiRecipient: has('ssi'),
    categoricallyEligible: false,
    ssnVerified: true,
    guardianConsentPresent: false,
    isPhiladelphiaResident: local ? yesNo(answers.philadelphiaResident) : null,
    isOwnerOccupied: local ? yesNo(answers.ownerOccupied) : null,
    isPhiladelphiaBusiness: local ? yesNo(answers.philadelphiaBusiness) : null,
    businessGrossReceiptsAnnual:
      local && answers.businessGrossReceiptsAnnual.trim()
        ? plainNumber(answers.businessGrossReceiptsAnnual)
        : null,
  };
}

const dollars = (raw: string) => {
  const value = plainNumber(raw) ?? 0;
  return `$${value.toLocaleString('en-US')}`;
};

const HEALTH_WORDS: Record<HealthAnswer, string> = {
  disability: 'A disability',
  medicare: 'Medicare',
  ssi: 'SSI',
};

export const BILL_WORDS: Record<UtilityBill, string> = {
  heating: 'Heating',
  cooling: 'Air conditioning',
  electricity: 'Electricity for lights and appliances',
  gas: 'Cooking gas or other fuel',
  water: 'Water',
  sewer: 'Sewer',
  trash: 'Trash pickup',
  phone: 'Phone',
  energy_assistance:
    'We got help with energy bills in the last 12 months, such as LIHEAP',
};

/** The answer as the visitor gave it, for the page where they check their answers. */
export function answerInWords(
  question: QuestionId,
  answers: ApplyAnswers,
  placeName: string,
): string {
  const word = (answer: YesNo | null) =>
    answer === 'yes' ? 'Yes' : answer === 'no' ? 'No' : 'Not answered';
  switch (question) {
    case 'place':
      return placeName;
    case 'people':
      return answers.householdSize.trim();
    case 'age':
      return answers.applicantAge.trim();
    case 'children':
      return word(answers.children);
    case 'tax-children':
      return answers.taxChildren.trim();
    case 'pregnant':
      return word(answers.pregnant);
    case 'health':
      return answers.health?.length
        ? answers.health.map(item => HEALTH_WORDS[item]).join(', ')
        : 'None of these';
    case 'pay':
      return `${dollars(answers.monthlyEarnedIncome)} a month`;
    case 'other-money':
      return `${dollars(answers.monthlyUnearnedIncome)} a month`;
    case 'savings':
      return dollars(answers.countableResources);
    case 'rent':
      return `${dollars(answers.rentOrMortgage)} a month`;
    case 'bills': {
      if (!answers.utilityBills) return 'Not sure';
      if (!answers.utilityBills.length) return 'None of these';
      const bills = answers.utilityBills
        .map(bill => BILL_WORDS[bill])
        .join(', ');
      return paysBills(answers.utilityBills)
        ? `${bills}. ${dollars(answers.utilityCosts)} a month`
        : bills;
    }
    case 'farm-work':
      if (!answers.farmWork) return 'Not sure';
      if (answers.farmWork === 'no') return 'No';
      return answers.farmWork === 'other_income'
        ? 'Yes, and we have other income this month'
        : 'Yes, and we have little or no other income this month';
    case 'philadelphia':
      return [
        `Lives in Philadelphia: ${word(answers.philadelphiaResident).toLowerCase()}`,
        `Owns and lives in the home: ${word(answers.ownerOccupied).toLowerCase()}`,
        `Runs a business there: ${word(answers.philadelphiaBusiness).toLowerCase()}`,
        ...(answers.businessGrossReceiptsAnnual.trim()
          ? [
              `Business receipts: ${dollars(answers.businessGrossReceiptsAnnual)} a year`,
            ]
          : []),
      ].join('. ');
  }
}
