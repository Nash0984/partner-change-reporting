// Expedited SNAP service, 7 CFR 273.2(i)(1) and (i)(3)(i): who must get benefits within 7 days.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {
  ExpeditedSnapDeadline,
  ExpeditedSnapNote,
  ExpeditedSnapNotice,
} from '../../partner-portal-jawn/src/pages/ExpeditedSnap.tsx';
import {ExpeditedSnapQuestions} from '../../partner-portal-jawn/src/pages/ExpeditedSnapQuestions.tsx';
import {
  expeditedSnapAnswerProblems,
  expeditedSnapService,
  farmWorkQuestionFigures,
} from '../src/eligibility/expedited-snap.js';

const partnerPortal = new URL(
  '../../partner-portal-jawn/package.json',
  import.meta.url,
);
const requirePartner = createRequire(partnerPortal);
const React = requirePartner('react');
const {renderToStaticMarkup} = requirePartner('react-dom/server');

const DAY = '2026-12-25';
const SERVICE = {expeditedService: {days: 7, authority: '7 CFR 273.2(i)'}};
// Every question answered, in a place with no standard utility allowance.
const household = (income, cash, shelter = 0) => ({
  monthlyEarnedIncome: income,
  countableResources: cash,
  shelterCosts: shelter,
  utilityBills: [],
  farmWork: 'no',
});
const entitled = profile =>
  Boolean(expeditedSnapService(profile, DAY).expeditedService);

test('income under $150 with no more than $100 on hand', () => {
  assert.deepEqual(expeditedSnapService(household(0, 0), DAY), SERVICE);
  assert.deepEqual(expeditedSnapService(household(150, 0), DAY), {});
  assert.equal(entitled(household(149.99, 100)), true);
  assert.equal(entitled(household(150, 0)), false);
  assert.equal(entitled(household(0, 100.01)), false);
});

test('income and cash together below rent or mortgage and utilities', () => {
  assert.equal(entitled(household(1000, 199.99, 1200)), true);
  assert.equal(entitled(household(1000, 200, 1200)), false);
  assert.equal(entitled(household(1000, 200, 0)), false);
});

test('unearned income counts as much as earned income', () => {
  const both = {
    monthlyEarnedIncome: 75,
    monthlyUnearnedIncome: 74.99,
    countableResources: 0,
  };
  assert.equal(entitled(both), true);
  assert.equal(entitled({...both, monthlyUnearnedIncome: 75}), false);
});

test('a day the shared rules do not cover gives no deadline', () => {
  assert.deepEqual(expeditedSnapService(household(0, 0), '2010-01-01'), {
    expeditedServiceCheck: ['no_rule'],
  });
  assert.equal(farmWorkQuestionFigures('2010-01-01'), null);
});

test('a farmworker household with no other pay and no more than $100', () => {
  const farm = {
    ...household(900, 100),
    farmWork: 'pay_ended_or_not_started',
  };
  assert.equal(entitled(farm), true);
  assert.equal(entitled({...farm, countableResources: 100.01}), false);
  assert.equal(entitled({...farm, farmWork: 'other_income'}), false);
  assert.equal(entitled({...farm, farmWork: 'no'}), false);
  // 7 CFR 273.10(e)(3): $25, 30 days before and 10 days after.
  assert.deepEqual(farmWorkQuestionFigures(DAY), {
    newJobPay: 25,
    daysBefore: 30,
    daysAfter: 10,
  });
});

test('the bills a household pays decide its utility allowance', () => {
  // Pennsylvania from October 2026: $887 with heating or cooling, $505 for two other bills, $132 for one and $111 for a
  // phone. With $500 rent, the income just under rent plus the allowance is entitled and the income at it is not.
  const at = (income, utilityBills, more = {}) =>
    entitled({
      ...household(income, 0, 500),
      jurisdictionCode: 'US-PA',
      householdSize: 1,
      applicantAge: 40,
      utilityBills,
      ...more,
    });
  for (const [bills, allowance] of [
    [['heating'], 887],
    [['cooling', 'water'], 887],
    [['water', 'trash'], 505],
    [['electricity', 'phone'], 505],
    [['sewer'], 132],
    [['phone'], 111],
    [[], 0],
  ]) {
    assert.equal(at(500 + allowance - 0.01, bills), true, bills.join());
    assert.equal(at(500 + allowance, bills), false, bills.join());
  }
  // Energy assistance counts like a heating bill only with a member who is 60 or older or disabled.
  const helped = ['energy_assistance'];
  assert.equal(at(1386, helped), false);
  assert.equal(at(1386, helped, {applicantAge: 60}), true);
  assert.equal(at(1386, helped, {hasDisability: true}), true);
  assert.equal(at(1387, helped, {applicantAge: 60}), false);
});

test('own utility bills count where they are higher than the allowance', () => {
  const own = {
    ...household(1450, 0, 1500),
    utilityCosts: 1000,
    utilityBills: ['heating'],
    jurisdictionCode: 'US-PA',
  };
  assert.equal(entitled(own), true);
  assert.equal(entitled({...own, monthlyEarnedIncome: 1500}), false);
  // The allowance replaces the bills. It is not added to them.
  assert.equal(
    entitled({
      ...own,
      monthlyEarnedIncome: 1400,
      shelterCosts: 700,
      utilityCosts: 200,
    }),
    false,
  );
});

test('staff are told what to find out when it could change the answer', () => {
  const checkOf = profile =>
    expeditedSnapService(
      {...household(1000, 50, 500), jurisdictionCode: 'US-PA', ...profile},
      DAY,
    ).expeditedServiceCheck;
  assert.equal(checkOf({}), undefined);

  assert.deepEqual(checkOf({farmWork: null}), ['farm_work']);
  assert.equal(checkOf({farmWork: null, countableResources: 101}), undefined);

  assert.deepEqual(checkOf({utilityBills: null}), ['utility_bills']);
  // $500 rent and the largest allowance, $887, still do not reach this income.
  assert.equal(
    checkOf({utilityBills: null, monthlyEarnedIncome: 1400}),
    undefined,
  );

  // $388 for one to three people in Virginia and $493 for more, $397 in DC, $504 in Indiana, $434 in New Mexico and $706 in
  // Michigan, all from October 2026.
  for (const [place, householdSize, allowance] of [
    ['US-VA', 1, 388],
    ['US-VA', 4, 493],
    ['US-DC', 1, 397],
    ['US-IN', 1, 504],
    ['US-NM', 1, 434],
    ['US-MI', 1, 706],
  ]) {
    const at = monthlyEarnedIncome =>
      entitled({
        ...household(monthlyEarnedIncome, 0, 500),
        jurisdictionCode: place,
        householdSize,
        utilityBills: ['heating'],
      });
    assert.equal(at(500 + allowance - 1), true, place);
    assert.equal(at(500 + allowance), false, place);
  }

  // The shared rules have no October 2026 amount for Guam.
  assert.deepEqual(
    checkOf({jurisdictionCode: 'US-GU', utilityBills: ['heating']}),
    ['utility_allowance'],
  );
  assert.equal(
    checkOf({jurisdictionCode: 'US-GU', utilityBills: []}),
    undefined,
  );

  // New York: $908 in most places, $1,023 in Nassau and Suffolk, $1,100 in the city.
  const newYork = {jurisdictionCode: 'US-NY', utilityBills: ['heating']};
  const income = monthlyEarnedIncome => ({...newYork, monthlyEarnedIncome});
  assert.equal(entitled({...household(1357, 50, 500), ...newYork}), true);
  assert.deepEqual(checkOf(income(1358)), ['utility_area']);
  assert.deepEqual(checkOf(income(1549)), ['utility_area']);
  assert.equal(checkOf(income(1550)), undefined);
  assert.equal(
    checkOf({...income(1550), jurisdictionCode: 'US-NY-NYC'}),
    undefined,
  );
  assert.equal(
    entitled({
      ...household(1549, 50, 500),
      ...newYork,
      jurisdictionCode: 'US-NY-NYC',
    }),
    true,
  );
});

test('answers that make no sense are refused', () => {
  assert.deepEqual(
    expeditedSnapAnswerProblems({
      shelterCosts: 500,
      utilityCosts: 500,
      utilityBills: ['heating', 'energy_assistance'],
      farmWork: 'other_income',
    }),
    [],
  );
  assert.deepEqual(
    expeditedSnapAnswerProblems({utilityBills: null, farmWork: null}),
    [],
  );
  for (const [wrong, message] of [
    [{utilityBills: 'heating'}, /utilityBills/],
    [{utilityBills: ['cable']}, /utilityBills/],
    [{shelterCosts: 100, utilityCosts: 101}, /utilityCosts/],
    [{shelterCosts: 100, utilityCosts: -1}, /utilityCosts/],
    [{utilityCosts: 1}, /utilityCosts/],
    [{farmWork: 'yes'}, /farmWork/],
    [{farmWork: true}, /farmWork/],
  ]) {
    const problems = expeditedSnapAnswerProblems(wrong);
    assert.equal(problems.length, 1);
    assert.match(problems[0], message);
  }
});

test('applicants and staff see the deadline, and see none when there is none', t => {
  const originalReact = globalThis.React;
  globalThis.React = React;
  t.after(() => {
    globalThis.React = originalReact;
  });
  const text = (component, props) =>
    renderToStaticMarkup(React.createElement(component, props)).replace(
      /<[^>]+>/g,
      '',
    );
  const snap = {
    programCode: 'SNAP',
    ...expeditedSnapService(household(0, 0), DAY),
  };
  const application = {
    selectedPrograms: ['SNAP'],
    submittedAt: new Date(2026, 11, 25, 15).toISOString(),
    screeningResults: [snap],
  };
  const plain = {...application, screeningResults: [{programCode: 'SNAP'}]};

  assert.match(
    text(ExpeditedSnapNote, {result: snap}),
    /within 7 days of your application \(7 CFR 273\.2\(i\)\)/,
  );
  assert.equal(text(ExpeditedSnapNote, {result: {programCode: 'SNAP'}}), '');
  for (const demonstration of [false, true]) {
    assert.match(
      text(ExpeditedSnapNotice, {application, demonstration}),
      /by Jan 1, 2027/,
    );
    assert.equal(
      text(ExpeditedSnapNotice, {application: plain, demonstration}),
      '',
    );
  }
  assert.equal(
    text(ExpeditedSnapDeadline, {application}),
    'Benefits due by Jan 1, 2027',
  );
  assert.equal(
    text(ExpeditedSnapDeadline, {application: plain}),
    'Not shown by the answers',
  );
  assert.equal(
    text(ExpeditedSnapDeadline, {
      application: {
        ...plain,
        screeningResults: [
          {
            programCode: 'SNAP',
            expeditedServiceCheck: ['farm_work', 'utility_allowance'],
          },
        ],
      },
    }),
    'Check today Ask about migrant or seasonal farm work. Look up the utility allowance for this household. The portal has no amount for it.',
  );
  assert.equal(
    text(ExpeditedSnapDeadline, {
      application: {...plain, selectedPrograms: ['MEDICAID']},
    }),
    'No SNAP listed',
  );
});

test('the Apply page asks both questions with the amounts from the shared rules', t => {
  const originalReact = globalThis.React;
  globalThis.React = React;
  t.after(() => {
    globalThis.React = originalReact;
  });
  const html = answers =>
    renderToStaticMarkup(
      React.createElement(ExpeditedSnapQuestions, {
        answers: {
          utilityBills: null,
          utilityCosts: '0',
          farmWork: null,
          ...answers,
        },
        farmWorkQuestion: farmWorkQuestionFigures(DAY),
        onChange: () => {},
      }),
    );
  const blank = html({});
  assert.match(blank, /Which of these bills does your household pay\?/);
  assert.match(blank, /do migrant or seasonal farm work\?/);
  assert.match(
    blank,
    /paid \$25 or less in the last 30 days and will pay \$25 or less in the next 10 days/,
  );
  assert.doesNotMatch(blank, /checked=""/);
  assert.doesNotMatch(blank, /input-public-utility-costs/);
  assert.match(html({utilityBills: ['water']}), /input-public-utility-costs/);
  assert.doesNotMatch(
    html({utilityBills: ['energy_assistance']}),
    /input-public-utility-costs/,
  );
  // Each bill on the page is one the server knows.
  const codes = [...blank.matchAll(/checkbox-public-bill-(\w+)/g)]
    .map(([, code]) => code)
    .filter(code => code !== 'none');
  assert.equal(codes.length, 9);
  assert.deepEqual(expeditedSnapAnswerProblems({utilityBills: codes}), []);
  for (const [, farmWork] of blank.matchAll(/radio-public-farm-work-(\w+)/g)) {
    assert.deepEqual(expeditedSnapAnswerProblems({farmWork}), []);
  }
});

test('the Apply page and the staff list show it', () => {
  const page = name =>
    readFileSync(new URL(`src/pages/${name}.tsx`, partnerPortal), 'utf8');
  assert.match(page('ApplyPage'), /<ExpeditedSnapQuestions\s+answers=/);
  assert.match(page('ApplyPage'), /<ExpeditedSnapNote result=\{res\} \/>/);
  assert.match(
    page('ApplyPage'),
    /<ExpeditedSnapNotice\s+application=\{submitted\}/,
  );
  assert.match(
    page('ApplicationsPage'),
    /<ExpeditedSnapDeadline application=\{app\} \/>/,
  );
});
