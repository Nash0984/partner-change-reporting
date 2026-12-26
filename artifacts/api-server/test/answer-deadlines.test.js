// The last day to answer a notice: recorded by staff from the notice that went out, shown to the person, never guessed.
import {test, before} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {
  hearingRequest,
  medicaidNoticeResponse,
} from '../src/eligibility/notice-and-hearing-days.js';
import {
  medicaidLastDay,
  personAnswerDeadlines,
} from '../src/partner-reporting/answer-deadlines.js';
import {exampleCase} from '../src/partner-reporting/example-case.js';
import {handle} from '../src/partner-reporting/routes.js';
import {setBreachRangeLookup} from '../src/partner-reporting/staff-accounts.js';
import {
  DEFAULT_TEST_AGENCY,
  provisionAgencyAdmin,
  provisionTestAgency,
  signInAgencyAdmin,
  signInStaffForTest,
} from './agency-fixture.js';

setBreachRangeLookup(async () => '');
const env = {
  PUBLIC_ORIGIN: 'https://reports.example.gov',
  AGENCY_KEY: DEFAULT_TEST_AGENCY.agencyKey,
};
let q;
let staff;
let snapOnly;
let address = 0;
const call = (method, path, body = null, headers = staff) => {
  address += 1;
  return handle(
    {
      method,
      path,
      body,
      rawBody: '',
      headers,
      ip: `10.8.${Math.floor(address / 250)}.${address % 250}`,
      agencyKey: env.AGENCY_KEY,
    },
    q,
    env,
  );
};
const day = offset =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const url = (caseId, rest = '') =>
  `/v1/staff/cases/${caseId}/answer-deadlines${rest}`;
const short = (program, ...months) =>
  months.map(month => ({month, results: [{program, status: 'short'}]}));
async function record(caseId, body, headers) {
  const r = await call(
    'POST',
    url(caseId),
    {program: 'medicaid', months: ['2026-02'], ...body},
    headers,
  );
  return r;
}

before(async () => {
  const pg = new PGlite();
  const rawQ = async (text, params = []) => (await pg.query(text, params)).rows;
  rawQ.tx = statements =>
    pg.transaction(async tx => {
      const out = [];
      for (const [text, params] of statements)
        out.push((await tx.query(text, params)).rows);
      return out;
    });
  ({agencyQuery: q} = await provisionTestAgency(rawQ));
  await provisionAgencyAdmin(rawQ, {
    agencyKey: env.AGENCY_KEY,
    username: 'owner',
    displayName: 'Agency Owner',
    password: 'river lantern copper meadow',
  });
  staff = (
    await signInAgencyAdmin(q, env, {
      agencyKey: env.AGENCY_KEY,
      username: 'owner',
      password: 'river lantern copper meadow',
    })
  ).headers;
  await provisionAgencyAdmin(rawQ, {
    agencyKey: env.AGENCY_KEY,
    username: 'snapworker',
    displayName: 'SNAP Worker',
    programs: ['snap'],
    isOwner: false,
  });
  snapOnly = (await signInStaffForTest(q, {username: 'snapworker'})).headers;
});

test('the Medicaid day count comes from the shared rules, and the day the notice arrives is the first day', () => {
  const {receivedAfterDays, answerWithinDays} = medicaidNoticeResponse();
  assert.deepEqual([receivedAfterDays, answerWithinDays], [5, 30]);
  // 42 CFR 435.558(a)(2), (c)(4): dated August 1, taken to arrive August 6, so September 4 is day 30.
  assert.equal(medicaidLastDay({noticeDate: '2027-08-01'}), '2027-09-04');
  assert.equal(
    medicaidLastDay({noticeDate: '2027-08-01', receivedOn: '2027-08-20'}),
    '2027-09-18',
  );
  // A later day printed on the notice stands. An earlier one never shortens the person's time.
  assert.equal(
    medicaidLastDay({noticeDate: '2027-08-01', dateOnNotice: '2027-09-30'}),
    '2027-09-30',
  );
  assert.equal(
    medicaidLastDay({noticeDate: '2027-08-01', dateOnNotice: '2027-08-15'}),
    '2027-09-04',
  );
  // Across a year end and a leap day.
  assert.equal(medicaidLastDay({noticeDate: '2028-01-26'}), '2028-02-29');
  assert.equal(medicaidLastDay({noticeDate: '2027-12-01'}), '2028-01-04');
});

test('the person sees the last day, and the count on each side of it', async () => {
  for (const [caseId, sentDaysAgo, daysLeft] of [
    ['C-8101', 33, 1],
    ['C-8102', 34, 0],
    ['C-8103', 35, -1],
  ]) {
    const r = await record(caseId, {noticeDate: day(-sentDaysAgo)});
    assert.equal(r.status, 201);
    assert.equal(r.body.deadline.lastDay, day(daysLeft));
    const [item] = await personAnswerDeadlines(
      q,
      caseId,
      short('medicaid', '2026-02'),
    );
    assert.equal(item.lastDay, day(daysLeft));
    assert.equal(item.daysLeft, daysLeft);
    assert.equal(item.countedAsReceivedOn, day(5 - sentDaysAgo));
  }
});

test('with no recorded notice the person is told there is no date, and none is worked out', async () => {
  const items = await personAnswerDeadlines(q, 'C-8110', [
    ...short('medicaid', '2026-03', '2026-02'),
    ...short('snap', '2026-02'),
  ]);
  assert.deepEqual(
    items.map(item => [item.program, item.months, item.lastDay, item.daysLeft]),
    [
      ['snap', ['2026-02'], null, null],
      ['medicaid', ['2026-02', '2026-03'], null, null],
    ],
  );
  assert.deepEqual(await personAnswerDeadlines(q, 'C-8110', []), []);
  // This month is not over, so with no notice there is nothing to answer yet.
  assert.deepEqual(
    await personAnswerDeadlines(q, 'C-8110', short('snap', day(0).slice(0, 7))),
    [],
  );
});

test('a settled month drops out, and a month with no notice still shows without a date', async () => {
  await record('C-8111', {
    months: ['2026-02', '2026-03', '2026-02'],
    noticeDate: day(-3),
  });
  const items = await personAnswerDeadlines(q, 'C-8111', [
    {month: '2026-02', results: [{program: 'medicaid', status: 'met'}]},
    ...short('medicaid', '2026-03', '2026-04'),
  ]);
  assert.deepEqual(
    items.map(item => [item.months, item.lastDay]),
    [
      [['2026-03'], day(31)],
      [['2026-04'], null],
    ],
  );
  assert.deepEqual(
    await personAnswerDeadlines(q, 'C-8111', [
      {month: '2026-02', results: [{program: 'medicaid', status: 'met'}]},
      {month: '2026-03', results: [{program: 'medicaid', status: 'exempt'}]},
    ]),
    [],
  );
  // The portal has no rule for the month, but the agency's notice still asks for an answer.
  assert.equal(
    (
      await personAnswerDeadlines(q, 'C-8111', [
        {month: '2026-02', results: [{program: 'medicaid', status: 'unknown'}]},
      ])
    )[0].lastDay,
    day(31),
  );
});

test('days still open come first, and days long passed are left out', async () => {
  for (const [daysAgo, month] of [
    [60, '2026-03'],
    [5, '2026-05'],
    [20, '2026-04'],
    [126, '2026-01'],
  ])
    await record('C-8112', {months: [month], noticeDate: day(-daysAgo)});
  const items = await personAnswerDeadlines(
    q,
    'C-8112',
    short('medicaid', '2026-01', '2026-03', '2026-04', '2026-05'),
  );
  assert.deepEqual(
    items.map(item => [item.months[0], item.daysLeft]),
    [
      ['2026-04', 14],
      ['2026-05', 29],
      ['2026-03', -26],
    ],
  );
});

test('SNAP uses the last day the notice gives, and staff must enter it', async () => {
  const without = await record('C-8120', {
    program: 'snap',
    noticeDate: day(-2),
  });
  assert.equal(without.status, 422);
  assert.match(without.body.error, /last day to answer that the notice gives/);
  const saved = await record('C-8120', {
    program: 'snap',
    noticeDate: day(-2),
    dateOnNotice: day(9),
    hearingBy: day(88),
  });
  assert.equal(saved.status, 201);
  assert.equal(saved.body.deadline.lastDay, day(9));
  const [item] = await personAnswerDeadlines(
    q,
    'C-8120',
    short('snap', '2026-02'),
  );
  assert.deepEqual(
    [item.lastDay, item.daysLeft, item.hearingBy, item.countedAsReceivedOn],
    [day(9), 9, day(88), null],
  );
});

test('a Medicaid notice cannot give fewer days than the rule', async () => {
  const early = await record('C-8130', {
    noticeDate: day(-1),
    dateOnNotice: day(32),
  });
  assert.equal(early.status, 422);
  assert.match(early.body.error, new RegExp(`until ${day(33)}`));
  assert.match(early.body.error, /435\.558/);
  const exact = await record('C-8130', {
    noticeDate: day(-1),
    dateOnNotice: day(33),
  });
  assert.equal(exact.status, 201);
});

test('impossible entries are refused in plain words', async () => {
  for (const [body, message] of [
    [{noticeDate: day(2)}, /cannot be after today/],
    [{noticeDate: day(-1), dateOnNotice: day(3650)}, /more than a year/],
    [{noticeDate: day(-1), hearingBy: day(3650)}, /more than a year/],
    [{noticeDate: '2027-02-30'}, /date printed on the notice/],
    [{}, /date printed on the notice/],
    [{noticeDate: day(-1), months: []}, /Choose the months/],
    [{noticeDate: day(-1), months: ['2027-13']}, /Choose the months/],
    [{noticeDate: day(-1), dateOnNotice: day(-1)}, /has to be after/],
    [{noticeDate: day(-1), hearingBy: day(-1)}, /hearing has to be after/],
    [{noticeDate: day(-1), program: 'liheap'}, /SNAP or Medicaid/],
  ]) {
    const r = await record('C-8131', body);
    assert.equal(r.status, 422, JSON.stringify(body));
    assert.match(r.body.error, message);
  }
  assert.equal((await record('x!', {noticeDate: day(-1)})).status, 422);
  const listed = await call('GET', url('C-8131'));
  assert.deepEqual(listed.body.deadlines, []);
});

test('a person who shows the notice came late gets their full days from that day', async () => {
  const {
    body: {deadline},
  } = await record('C-8140', {noticeDate: day(-20)});
  const correct = body =>
    call('POST', url('C-8140', `/${deadline.id}/receipt`), body);
  // The rule already counts it as received 5 days after its date.
  assert.equal(
    (await correct({receivedOn: day(-15), reason: 'Postmark'})).status,
    422,
  );
  assert.equal(
    (await correct({receivedOn: day(2), reason: 'Postmark'})).status,
    422,
  );
  assert.equal((await correct({receivedOn: day(-14)})).status, 422);
  const changed = await correct({
    receivedOn: day(-4),
    reason: 'Envelope postmarked late',
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.deadline.lastDay, day(25));
  const [item] = await personAnswerDeadlines(
    q,
    'C-8140',
    short('medicaid', '2026-02'),
  );
  assert.deepEqual(
    [item.lastDay, item.countedAsReceivedOn],
    [day(25), day(-4)],
  );
  const snap = await record('C-8141', {
    program: 'snap',
    noticeDate: day(-20),
    dateOnNotice: day(3),
  });
  assert.equal(
    (
      await call('POST', url('C-8141', `/${snap.body.deadline.id}/receipt`), {
        receivedOn: day(-4),
        reason: 'Late mail',
      })
    ).status,
    422,
  );
});

test('a notice taken off stays on record and stops showing to the person', async () => {
  const {
    body: {deadline},
  } = await record('C-8150', {noticeDate: day(-2)});
  const off = body =>
    call('POST', url('C-8150', `/${deadline.id}/withdraw`), body);
  assert.equal((await off({})).status, 422);
  assert.equal((await off({reason: 'Wrong case'})).status, 200);
  assert.equal((await off({reason: 'Wrong case'})).status, 404);
  const [item] = await personAnswerDeadlines(
    q,
    'C-8150',
    short('medicaid', '2026-02'),
  );
  assert.equal(item.lastDay, null);
  const listed = await call('GET', url('C-8150'));
  assert.equal(listed.body.deadlines[0].withdrawnReason, 'Wrong case');
  const log = await q(
    "select action from audit_log where detail->>'caseId' = 'C-8150' order by id",
  );
  assert.deepEqual(
    log.map(row => row.action),
    ['ANSWER_DEADLINE_RECORDED', 'ANSWER_DEADLINE_WITHDRAWN'],
  );
});

test('staff see and change only the programs assigned to them, on the case they name', async () => {
  const {
    body: {deadline},
  } = await record('C-8160', {noticeDate: day(-2)});
  assert.equal(
    (await record('C-8160', {noticeDate: day(-2)}, snapOnly)).status,
    403,
  );
  const listed = await call('GET', url('C-8160'), null, snapOnly);
  assert.deepEqual(listed.body.deadlines, []);
  const off = {reason: 'Not mine'};
  assert.equal(
    (
      await call(
        'POST',
        url('C-8160', `/${deadline.id}/withdraw`),
        off,
        snapOnly,
      )
    ).status,
    404,
  );
  assert.equal(
    (await call('POST', url('C-8161', `/${deadline.id}/withdraw`), off)).status,
    404,
  );
  assert.equal((await call('GET', url('C-8160'), null, {})).status, 401);
});

test('the signed-in person gets their dates and hearing rights with their own case', async () => {
  const code = await call('POST', '/v1/staff/people/C-1002/access-code');
  const signedIn = await call(
    'POST',
    '/v1/person/sign-in',
    {caseId: 'C-1002', code: code.body.code},
    {},
  );
  const mine = await call('GET', '/v1/person/verification-status', null, {
    cookie: signedIn.headers['Set-Cookie'].split(';')[0],
  });
  assert.equal(mine.status, 200);
  const {
    answerDeadlines,
    rules: {hearingRights, hoursNeeded, medicaidMonthlyPay},
  } = mine.body.overview;
  assert.deepEqual(hoursNeeded, {snap: 80, medicaid: 80});
  assert.equal(medicaidMonthlyPay, 580);
  // The starting data records one Medicaid notice sent 10 days ago.
  const medicaid = answerDeadlines.find(item => item.program === 'medicaid');
  assert.equal(medicaid.lastDay, day(24));
  assert.equal(medicaid.daysLeft, 24);
  assert.doesNotMatch(JSON.stringify(answerDeadlines), /staff:|recordedBy/);
  assert.deepEqual(hearingRights, [
    {program: 'snap', ...hearingRequest('snap')},
    {program: 'medicaid', ...hearingRequest('medicaid')},
  ]);
  assert.deepEqual(
    hearingRights.map(right => right.days),
    [90, 90],
  );

  // A program the person does not have asks nothing of them.
  const programsShown = async () => {
    const seen = await call('GET', '/v1/person/verification-status', null, {
      cookie: signedIn.headers['Set-Cookie'].split(';')[0],
    });
    return seen.body.months[0].results.map(result => result.program);
  };
  assert.deepEqual(await programsShown(), ['snap', 'medicaid']);
  const off = await call('POST', '/v1/staff/cases/C-1002/program-status', {
    program: 'snap',
    status: 'not_enrolled',
  });
  assert.equal(off.status, 200);
  assert.deepEqual(await programsShown(), ['medicaid']);

  const session = await call('GET', '/v1/person/session', null, {
    cookie: signedIn.headers['Set-Cookie'].split(';')[0],
  });
  assert.ok(
    session.body.secondsLeft > 3500 && session.body.secondsLeft <= 3600,
  );
});

test('the example case follows the same rules as a real one, and only the demonstration agency serves it', async () => {
  const {status, today, consents} = exampleCase();
  assert.equal(today, '2027-08-14');
  const [snap, medicaid] = status.overview.answerDeadlines;
  assert.deepEqual(
    [snap.program, snap.lastDay, snap.daysLeft],
    ['snap', '2027-08-24', 10],
  );
  assert.deepEqual(
    [medicaid.program, medicaid.lastDay, medicaid.countedAsReceivedOn],
    ['medicaid', '2027-09-05', '2027-08-07'],
  );
  const july = status.months[0].results;
  assert.deepEqual(
    july.map(result => [
      result.status,
      result.hoursCounted,
      result.hoursNeeded,
    ]),
    [
      ['short', 45, 80],
      ['short', 20, 80],
    ],
  );
  assert.ok(status.months[1].results.every(result => result.status === 'met'));
  assert.equal(consents.consents.length, 1);
  const real = await call('GET', '/v1/public/example-case', null, {});
  assert.equal(real.status, 404);
});
