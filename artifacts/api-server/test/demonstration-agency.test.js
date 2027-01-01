// The made-up agency behind the public Apply page of a demonstration site.
import {after, before, mock, test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createApp} from '../src/app.ts';
import {isDemonstrationAgencyOn} from '../src/eligibility/demonstration-agency.js';
import {closeZ3Pool} from '../src/eligibility/z3-engine.js';

const servers = [];
let demonstration;

// Any database call fails the test: a visitor's answers must never reach the database.
const databaseCalls = [];
const forbiddenQuery = Object.assign(
  async text => {
    databaseCalls.push(text);
    throw new Error('The demonstration must not use the database.');
  },
  {
    tx: async statements => {
      databaseCalls.push(statements);
      throw new Error('The demonstration must not use the database.');
    },
  },
);

async function start(env) {
  const server = createApp({
    query: forbiddenQuery,
    env,
    serveStatic: false,
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  servers.push(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {'content-type': 'application/json', ...headers},
      ...(body ? {body: JSON.stringify(body)} : {}),
    });
    return {status: res.status, headers: res.headers, body: await res.json()};
  };
}

before(async () => {
  // A day the shared rules cover, whatever day the tests run.
  mock.timers.enable({apis: ['Date'], now: new Date('2026-12-25T12:00:00Z')});
  demonstration = await start({DEMONSTRATION_AGENCY: 'true'});
});

after(async () => {
  mock.timers.reset();
  await Promise.all(
    servers.map(server => new Promise(resolve => server.close(resolve))),
  );
  await closeZ3Pool();
});

const screen = async profile => {
  const res = await demonstration('/v1/public/eligibility-screen', {profile});
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return Object.fromEntries(res.body.results.map(r => [r.programCode, r]));
};

test('the demonstration is off by default and never replaces a real agency', async () => {
  assert.equal(isDemonstrationAgencyOn({}), false);
  assert.equal(isDemonstrationAgencyOn({DEMONSTRATION_AGENCY: 'true'}), true);
  assert.equal(
    isDemonstrationAgencyOn({
      DEMONSTRATION_AGENCY: 'true',
      AGENCY_KEY: 'real-agency',
    }),
    false,
  );
  const off = await start({});
  const res = await off('/v1/public/applications', {profile: {}});
  assert.equal(res.status, 503);
});

test('the catalog names a made-up agency and jurisdiction with several programs', async () => {
  const {status, body} = await demonstration('/v1/eligibility/programs');
  assert.equal(status, 200);
  assert.equal(body.instanceScope.demonstration, true);
  assert.equal(
    body.instanceScope.agencyName,
    'Alder Valley Demonstration Benefits Agency',
  );
  assert.deepEqual(
    body.jurisdictions.map(j => j.name),
    ['Alder Valley Demonstration Area'],
  );
  assert.deepEqual(
    body.programs.map(p => p.code),
    ['SNAP', 'MEDICAID', 'WIC', 'NSLP', 'LIHEAP', 'LIFELINE'],
  );
});

test('a low-income family gets proved answers from current federal figures', async () => {
  const results = await screen({
    jurisdictionCode: 'ALDER-VALLEY',
    householdSize: 3,
    applicantAge: 34,
    monthlyEarnedIncome: 1500,
    shelterCosts: 900,
    hasMinorChild: true,
  });
  // 1500 - 300 earned income deduction - 217 standard = 983; shelter over half of it is 408 (900 - 492); net 575;
  // 30 percent is 173; 808 - 173 = 635.
  assert.equal(results.SNAP.outcome, 'eligible');
  assert.equal(results.SNAP.estimatedMonthlyAllotment, 635);
  assert.equal(results.SNAP.z3Verified, true);
  assert.equal(results.MEDICAID.outcome, 'eligible');
  assert.equal(results.WIC.outcome, 'additional_info_needed');
  assert.match(results.WIC.summary, /under 5/);
  assert.match(results.NSLP.summary, /^Free meals/);
  assert.equal(results.LIHEAP.outcome, 'eligible');
  assert.equal(results.LIFELINE.outcome, 'eligible');
});

test('income limits match the published monthly tables to the dollar', async () => {
  // 7 CFR 246.7 guidelines at 91 FR 23050: 185 percent for two people, one of them the expected baby, is $3,337 a month.
  const at = await screen({monthlyEarnedIncome: 3337, isPregnant: true});
  const over = await screen({monthlyEarnedIncome: 3338, isPregnant: true});
  assert.equal(at.WIC.outcome, 'eligible');
  assert.match(at.WIC.summary, /household of 2, counting the expected baby/);
  assert.equal(over.WIC.outcome, 'ineligible');
  // Medicaid at 138 percent: $2,489 for two, $1,836 for one.
  const [baby, overBaby, one, overOne] = await Promise.all([
    screen({monthlyEarnedIncome: 2489, isPregnant: true}),
    screen({monthlyEarnedIncome: 2490, isPregnant: true}),
    screen({monthlyEarnedIncome: 1836}),
    screen({monthlyEarnedIncome: 1837}),
  ]);
  assert.deepEqual(
    [baby, overBaby, one, overOne].map(({MEDICAID}) => MEDICAID.outcome),
    ['eligible', 'ineligible', 'eligible', 'ineligible'],
  );
  // SNAP gross income limit for one person from October 2026: $1,729.
  assert.equal(
    (await screen({monthlyEarnedIncome: 1729})).SNAP.outcome,
    'eligible',
  );
  assert.match(
    (await screen({monthlyEarnedIncome: 1730})).SNAP.summary,
    /^Monthly income of \$1,730 is over the \$1,729 limit for a household of 1\.$/,
  );
});

test('every SNAP result says which limit it was held against', async () => {
  const family = await screen({
    householdSize: 3,
    monthlyEarnedIncome: 1500,
    shelterCosts: 900,
  });
  // 7 CFR 273.9(a)(1): 130 percent of poverty for three people from October 2026 is $2,960 a month.
  assert.equal(
    family.SNAP.summary,
    'Monthly income of $1,500 is within the $2,960 limit for a household of 3. After deductions, $575 of the $1,500 monthly income counts.',
  );
  const older = await screen({applicantAge: 70, monthlyUnearnedIncome: 1500});
  assert.match(
    older.SNAP.summary,
    /^After deductions, \$1,283 of the \$1,500 monthly income counts\. That is within the \$1,330 limit/,
  );
  const olderOver = await screen({
    applicantAge: 70,
    monthlyUnearnedIncome: 2000,
  });
  assert.equal(olderOver.SNAP.outcome, 'ineligible');
  assert.match(olderOver.SNAP.summary, /That is over the \$1,330 limit/);
  const ssi = await screen({ssiRecipient: true, monthlyUnearnedIncome: 200});
  assert.match(ssi.SNAP.summary, /^A person who gets SSI has no SNAP income/);
  assert.match(ssi.SNAP.summary, /none of the \$200/);
});

test('answers that need other rules or other people are not guessed', async () => {
  const older = await screen({applicantAge: 70, monthlyUnearnedIncome: 900});
  assert.equal(older.MEDICAID.outcome, 'additional_info_needed');
  const alone = await screen({monthlyEarnedIncome: 500});
  assert.equal(alone.WIC.outcome, 'ineligible');
  assert.equal(alone.NSLP.outcome, 'ineligible');
  const saver = await screen({countableResources: 3001});
  assert.match(saver.SNAP.summary, /over the \$3,000 limit/);
});

test('a household that must get SNAP within 7 days is told so', async () => {
  const urgent = await screen({
    monthlyEarnedIncome: 1000,
    countableResources: 199.6,
    shelterCosts: 1200,
  });
  assert.deepEqual(urgent.SNAP.expeditedService, {
    days: 7,
    authority: '7 CFR 273.2(i)',
  });
  assert.equal(urgent.MEDICAID.expeditedService, undefined);
  const ordinary = await screen({monthlyEarnedIncome: 1000});
  assert.equal(ordinary.SNAP.expeditedService, undefined);
  const farmworker = await screen({
    monthlyEarnedIncome: 1000,
    farmWork: 'pay_ended_or_not_started',
  });
  assert.equal(farmworker.SNAP.expeditedService.days, 7);
  const {body} = await demonstration('/v1/eligibility/programs');
  assert.equal(body.farmWorkQuestion.newJobPay, 25);
});

test('a visitor cannot send in an application, and answers never reach the database', async () => {
  const {status} = await demonstration('/v1/public/applications', {
    selectedPrograms: ['SNAP'],
    profile: {monthlyEarnedIncome: 800},
    applicantName: 'Someone Real',
  });
  assert.equal(status, 503);
  await screen({monthlyEarnedIncome: 800});
  assert.deepEqual(databaseCalls, []);
});

test('bad input is refused in plain words', async () => {
  for (const [body, message] of [
    [{}, /household answers/],
    [{profile: {householdSize: 0}}, /householdSize/],
    [{profile: {jurisdictionCode: 'US-PA'}}, /only covers Alder Valley/],
    [{profile: {}, programCodes: ['SSI']}, /from this demonstration/],
  ]) {
    const res = await demonstration('/v1/public/eligibility-screen', body);
    assert.equal(res.status, 422);
    assert.match(res.body.error, message);
  }
  const none = await demonstration('/v1/public/eligibility-screen', {
    profile: {},
    programCodes: [],
  });
  assert.match(none.body.error, /at least one program/);
});

test('one address cannot send unlimited requests', async () => {
  const headers = {'x-forwarded-for': '203.0.113.9'};
  let last;
  for (let i = 0; i < 31; i++) {
    last = await demonstration(
      '/v1/public/eligibility-screen',
      {profile: {}, programCodes: ['WIC']},
      headers,
    );
  }
  assert.equal(last.status, 429);
  assert.equal(last.headers.get('retry-after'), '60');
});

test('the Apply page tells visitors it is a demonstration and hides the personal questions', () => {
  const page = readFileSync(
    new URL(
      '../../partner-portal-jawn/src/pages/ApplyPage.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  // Each notice hangs on the demonstration flag, so it shows there and nowhere else. The notice itself is the
  // strip above every public page, so the Apply page does not repeat it.
  const frame = readFileSync(
    new URL(
      '../../partner-portal-jawn/src/components/PublicPage.tsx',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(
    frame,
    /\{scope\?\.demonstration && \(\s*<p[^>]*strip-demonstration/,
  );
  assert.match(
    frame,
    /This agency is made up\. Nothing\s+you enter is saved\./,
  );
  assert.match(
    page,
    /\{demonstration \? \(\s*<p[^>]*text-demonstration-identity/,
  );
  assert.match(page, /skips them/);
});

test('once the shared rules run out, visitors are told staff would review', async t => {
  mock.timers.setTime(new Date('2027-10-01T12:00:00Z').getTime());
  t.after(() =>
    mock.timers.setTime(new Date('2026-12-25T12:00:00Z').getTime()),
  );
  const results = await screen({
    jurisdictionCode: 'ALDER-VALLEY',
    householdSize: 1,
    applicantAge: 34,
  });
  assert.deepEqual(
    [results.SNAP.outcome, results.LIFELINE.outcome],
    ['manual_review_required', 'manual_review_required'],
  );
});
