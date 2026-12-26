// The Apply pages ask only the questions that matter. These tests prove that leaving the others out changes no result.
import {before, mock, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  NO_ANSWERS,
  firstUnanswered,
  problemsWith,
  profileFrom,
  questionsFor,
  sectionsFor,
  whoToCount,
} from '../../partner-portal-jawn/src/applyQuestions.ts';
import {programWords} from '../../partner-portal-jawn/src/programWords.ts';
import {demonstrationRoutes} from '../src/eligibility/demonstration-agency.js';
import {validateProfileInput} from '../src/eligibility/ex-parte-engine.js';

let programs;
before(async () => {
  mock.timers.enable({apis: ['Date'], now: new Date('2026-12-25T12:00:00Z')});
  const {body} = await demonstrationRoutes({
    method: 'GET',
    path: '/v1/eligibility/programs',
  });
  programs = body.programs;
});
after(() => mock.timers.reset());

const demonstration = (oneProgram = null) => ({
  programs: oneProgram ? [oneProgram] : programs,
  oneProgram: Boolean(oneProgram),
  demonstration: true,
  asksPlace: false,
});

/** What the older one-page form sent for the same household: every answer, whether or not a program reads it. */
function everyAnswer(answers) {
  const number = raw => Number(raw || 0);
  const paysBills = answers.utilityBills?.some(b => b !== 'energy_assistance');
  const utilityCosts = paysBills ? number(answers.utilityCosts) : 0;
  return {
    jurisdictionCode: answers.jurisdictionCode,
    pathway: 'magi',
    medicaidCategory: 'adult_expansion',
    householdSize: number(answers.householdSize),
    applicantAge: number(answers.applicantAge),
    qualifyingChildren: number(answers.taxChildren),
    monthlyEarnedIncome: number(answers.monthlyEarnedIncome),
    monthlyUnearnedIncome: number(answers.monthlyUnearnedIncome),
    countableResources: number(answers.countableResources),
    dependentCareExpenses: 0,
    medicalExpenses: 0,
    shelterCosts: number(answers.rentOrMortgage) + utilityCosts,
    utilityCosts,
    utilityBills: answers.utilityBills,
    farmWork: answers.farmWork,
    investmentIncomeAnnual: 0,
    hasMinorChild: answers.children === 'yes',
    isPregnant: answers.pregnant === 'yes',
    hasDisability: Boolean(answers.health?.includes('disability')),
    medicareEnrolled: Boolean(answers.health?.includes('medicare')),
    ssiRecipient: Boolean(answers.health?.includes('ssi')),
    categoricallyEligible: false,
    ssnVerified: true,
    guardianConsentPresent: false,
    isPhiladelphiaResident: null,
    isOwnerOccupied: null,
    isPhiladelphiaBusiness: null,
    businessGrossReceiptsAnnual: null,
  };
}

// Same sequence every run, so a failure can be repeated.
function repeatableRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function households(count) {
  const random = repeatableRandom(20261226);
  const pick = list => list[Math.floor(random() * list.length)];
  const some = list => list.filter(() => random() < 0.4);
  return Array.from({length: count}, () => {
    const householdSize = pick(['1', '1', '2', '3', '5', '8']);
    const applicantAge = pick(['16', '17', '18', '30', '59', '60', '65', '80']);
    const adultAlone = householdSize === '1' && Number(applicantAge) >= 18;
    return {
      ...NO_ANSWERS,
      jurisdictionCode: 'ALDER-VALLEY',
      householdSize,
      applicantAge,
      children: adultAlone ? 'no' : pick(['yes', 'no']),
      taxChildren: pick(['0', '1', '3']),
      pregnant: pick(['yes', 'no']),
      health: some(['disability', 'medicare', 'ssi']),
      monthlyEarnedIncome: pick(['0', '140', '900', '1729', '2489', '4000']),
      monthlyUnearnedIncome: pick(['0', '9', '500', '1500']),
      countableResources: pick([
        '0',
        '99',
        '100',
        '101',
        '3000',
        '3001',
        '4600',
      ]),
      rentOrMortgage: pick(['0', '650', '1400']),
      utilityBills: pick([
        null,
        [],
        ['heating'],
        ['water', 'phone'],
        ['energy_assistance'],
      ]),
      utilityCosts: pick(['0', '80', '310']),
      farmWork: pick([null, 'no', 'pay_ended_or_not_started', 'other_income']),
    };
  });
}

/** Runs the real demonstration rules. The stand-in solver hands back the exact facts it was given. */
async function screen(profile, programCodes) {
  const solved = [];
  const {status, body} = await demonstrationRoutes(
    {
      method: 'POST',
      path: '/v1/public/eligibility-screen',
      ip: `198.51.100.${solved.length}-${Math.random()}`,
      body: {profile, ...(programCodes ? {programCodes} : {})},
    },
    async request => {
      solved.push(request);
      return {
        status: 'sat',
        uniqueness: 'unsat',
        model: {outcome_code: 0, benefit: 100, net_income: 200},
      };
    },
  );
  assert.equal(status, 200, JSON.stringify(body));
  return {results: body.results, solved};
}

test('leaving out questions changes no result, for every program and all of them together', async () => {
  const seen = new Set();
  for (const answers of households(400)) {
    for (const program of [null, ...programs]) {
      const context = demonstration(program);
      const codes = program ? [program.code] : undefined;
      const [older, newer] = await Promise.all([
        screen(everyAnswer(answers), codes),
        screen(profileFrom(context, answers), codes),
      ]);
      assert.deepEqual(newer, older, JSON.stringify({answers, program}));
      for (const result of newer.results) {
        seen.add(`${result.programCode} ${result.outcome}`);
        if (result.expeditedService) seen.add('expedited');
        if (result.expeditedServiceCheck) seen.add('expedited check');
      }
    }
  }
  // The households reach the answers that matter, so equal results mean something.
  for (const outcome of [
    'SNAP eligible',
    'SNAP ineligible',
    'MEDICAID eligible',
    'MEDICAID ineligible',
    'MEDICAID additional_info_needed',
    'WIC eligible',
    'WIC ineligible',
    'WIC additional_info_needed',
    'NSLP eligible',
    'NSLP ineligible',
    'LIHEAP eligible',
    'LIFELINE ineligible',
    'expedited',
    'expedited check',
  ]) {
    assert.ok(seen.has(outcome), `no household reached: ${outcome}`);
  }
});

test('each visit asks only what its programs read', () => {
  const adultAlone = {
    ...NO_ANSWERS,
    jurisdictionCode: 'ALDER-VALLEY',
    householdSize: '1',
    applicantAge: '40',
  };
  const family = {...adultAlone, householdSize: '4'};
  const only = code =>
    questionsFor(
      demonstration(programs.find(program => program.code === code)),
      family,
    );
  assert.deepEqual(only('LIFELINE'), ['people', 'pay', 'other-money']);
  assert.deepEqual(only('NSLP'), ['people', 'children', 'pay', 'other-money']);
  assert.ok(!only('SNAP').includes('pregnant'));
  const all = questionsFor(demonstration(), family);
  assert.equal(all.length, 11);
  assert.equal(
    questionsFor(demonstration(), adultAlone).length,
    10,
    'an adult who lives alone is not asked about children',
  );
  // A 17-year-old who lives alone is a child in the home, so the question stays.
  assert.ok(
    questionsFor(demonstration(), {
      ...adultAlone,
      applicantAge: '17',
    }).includes('children'),
  );
});

test('the household question follows how each program counts people', () => {
  const one = code =>
    whoToCount(demonstration(programs.find(program => program.code === code)));
  assert.match(one('SNAP'), /buy and cook food with/);
  assert.match(one('MEDICAID'), /claim on your taxes/);
  for (const code of ['WIC', 'NSLP', 'LIHEAP', 'LIFELINE'])
    assert.match(one(code), /share money and bills/);
  for (const text of [
    ...programs.map(p => one(p.code)),
    whoToCount(demonstration()),
  ])
    assert.match(text, /Do not count roommates/);
});

test('the number of steps never changes with the answers', () => {
  const steps = sectionsFor(demonstration(), 'ALDER-VALLEY');
  assert.deepEqual(steps, ['household', 'money', 'home', 'check']);
  const lifeline = programs.find(program => program.code === 'LIFELINE');
  assert.deepEqual(sectionsFor(demonstration(lifeline), 'ALDER-VALLEY'), [
    'household',
    'money',
    'check',
  ]);
});

test('a real agency still gets every question the older form showed', () => {
  const agency = (engine, jurisdictionScope = 'US', oneProgram = true) => ({
    programs: [{code: 'X', ruleEngine: engine, jurisdictionScope}],
    oneProgram,
    demonstration: false,
    asksPlace: true,
  });
  const answers = {
    ...NO_ANSWERS,
    jurisdictionCode: 'US-PA-PHL',
    householdSize: '3',
    applicantAge: '40',
  };
  const income = [
    'place',
    'people',
    'age',
    'children',
    'tax-children',
    'pregnant',
    'health',
    'pay',
    'other-money',
  ];
  const housing = ['rent', 'bills', 'farm-work'];
  assert.deepEqual(questionsFor(agency('z3_snap'), answers), [
    ...income,
    'savings',
    ...housing,
  ]);
  assert.deepEqual(questionsFor(agency('z3_medicaid'), answers), [
    ...income,
    'savings',
  ]);
  assert.deepEqual(questionsFor(agency('z3_income_test'), answers), income);
  assert.deepEqual(
    questionsFor(agency('z3_phl_homestead', 'US-PA-PHL'), answers),
    ['place', 'people', 'age', 'philadelphia'],
  );
  assert.deepEqual(
    questionsFor(agency('z3_phl_birt_exempt', 'US-PA-PHL'), answers),
    ['place', 'philadelphia'],
  );
  assert.deepEqual(questionsFor(agency('z3_snap', 'US', false), answers), [
    ...income,
    'savings',
    ...housing,
  ]);
});

test('blank and mistyped answers are caught before the server, in words that say what to do', () => {
  const answers = {...NO_ANSWERS, jurisdictionCode: 'ALDER-VALLEY'};
  assert.equal(firstUnanswered(demonstration(), answers), 'people');
  for (const id of questionsFor(demonstration(), answers)) {
    const [problem] = problemsWith(id, answers);
    assert.match(problem.message, /^(Enter|Choose) /, id);
  }
  const pay = raw =>
    problemsWith('pay', {...answers, monthlyEarnedIncome: raw}).length;
  assert.deepEqual(['0', '1,250', '$900.50', ' 40 '].map(pay), [0, 0, 0, 0]);
  assert.deepEqual(['-5', 'ten', '1.2.3', '1e9', ''].map(pay), [1, 1, 1, 1, 1]);
  const people = raw =>
    problemsWith('people', {...answers, householdSize: raw}).length;
  assert.deepEqual(['0', '1', '20', '21', '2.5'].map(people), [1, 0, 0, 1, 1]);
  const age = raw =>
    problemsWith('age', {...answers, applicantAge: raw}).length;
  assert.deepEqual(['0', '130', '131', ''].map(age), [0, 0, 1, 1]);
  // Not being sure is an answer. Staff are told to ask.
  assert.deepEqual(problemsWith('bills', {...answers, billsNotSure: true}), []);
  assert.deepEqual(
    problemsWith('farm-work', {...answers, farmWorkNotSure: true}),
    [],
  );
});

test('what the pages send is what the server accepts', () => {
  for (const answers of households(100)) {
    assert.deepEqual(
      validateProfileInput({
        ...profileFrom(demonstration(), answers),
        jurisdictionCode: 'US',
      }),
      [],
    );
  }
  const typed = profileFrom(demonstration(), {
    ...households(1)[0],
    monthlyEarnedIncome: '$1,250.50',
    rentOrMortgage: '1,400',
    utilityBills: ['heating'],
    utilityCosts: '100',
  });
  assert.equal(typed.monthlyEarnedIncome, 1250.5);
  assert.equal(typed.shelterCosts, 1500);
});

test('visitors never see staff or engineering words', () => {
  for (const file of [
    'pages/HomePage.tsx',
    'pages/ApplyPage.tsx',
    'components/PublicPage.tsx',
    'applyQuestions.ts',
  ]) {
    const source = readFileSync(
      new URL(`../../partner-portal-jawn/src/${file}`, import.meta.url),
      'utf8',
    );
    assert.doesNotMatch(
      source,
      /Non-MAGI|\bZ3\b|rules engine|countable |unearned income|neurosymbolic|ex parte/,
      file,
    );
  }
  for (const program of programs) {
    assert.notEqual(
      programWords(program).helps,
      program.fullName,
      `${program.code} needs plain words`,
    );
  }
});
