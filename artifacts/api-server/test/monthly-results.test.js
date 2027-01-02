// Monthly results: agency data first, partner records after, the result words, and the case record export.
import {test, before} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {handle} from '../src/partner-reporting/routes.js';
import {DEMO_PARTNERS} from '../src/partner-reporting/store.js';
import {setBreachRangeLookup} from '../src/partner-reporting/staff-accounts.js';
import {monthResult} from '../src/partner-reporting/monthly-results.js';
import {
  hearingRequest,
  medicaidNoticeResponse,
} from '../src/eligibility/notice-and-hearing-days.js';
import {
  jobSearchNote,
  validateActivity,
} from '../src/partner-reporting/rules.js';
import {
  medicaidMonthlyIncomeNeeded,
  monthlyHoursNeeded,
} from '../src/partner-reporting/work-hours-needed.js';
import {signerFor, partnerCall, grantConsent} from './partner-request.js';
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
let owner;
const call = (method, path, body = null, headers = owner, query = {}) =>
  handle(
    {
      method,
      path,
      body,
      rawBody: '',
      headers,
      query,
      ip: '10.20.0.1',
      agencyKey: env.AGENCY_KEY,
    },
    q,
    env,
  );

const agencyRow = o => ({
  id: 1,
  program: null,
  hours: null,
  monthly_income: null,
  exemption_code: null,
  source: 'State wage records',
  ...o,
});
const partnerRow = o => ({
  id: 1,
  kind: 'activity',
  status: 'approved',
  partner_name: 'Eastside Workforce Center',
  ...o,
});
const hoursBody = (month, hours, program) => ({
  ...(program ? {program} : {}),
  activityStartDate: `${month}-01`,
  activityEndDate: `${month}-28`,
  hoursCertified: hours,
});

test("SNAP: the agency's own hours decide first, and partner records are not needed", () => {
  const r = monthResult('snap', '2026-10', {
    agency: [agencyRow({month: '2026-10', kind: 'hours', hours: 80})],
    partner: [partnerRow({hours: 20, body: hoursBody('2026-10', 20)})],
  });
  assert.equal(r.status, 'met');
  assert.equal(r.decidedBy, 'agency hours');
  assert.deepEqual(
    r.sourcesChecked.map(s => s.source),
    ['Agency records', 'Approved partner records'],
  );
});

test('SNAP: agency and approved partner hours add up; pending reports do not count', () => {
  const r = monthResult('snap', '2026-10', {
    agency: [agencyRow({month: '2026-10', kind: 'hours', hours: 30})],
    partner: [
      partnerRow({id: 2, hours: 50, body: hoursBody('2026-10', 50)}),
      partnerRow({
        id: 3,
        status: 'pending',
        hours: 40,
        body: hoursBody('2026-10', 40),
      }),
    ],
  });
  assert.equal(r.status, 'met');
  assert.deepEqual(r.hours, {agency: 30, partners: 50, total: 80});
  assert.equal(r.pendingPartnerRecords, 1);
});

test('SNAP: job search counts only while under half the requirement (7 CFR 273.24(a)(3)(iii))', () => {
  const jss = hours =>
    partnerRow({
      hours,
      body: {...hoursBody('2026-10', hours), activityTypeCode: 'JSS'},
    });
  const wex = partnerRow({
    id: 9,
    hours: 45,
    body: {...hoursBody('2026-10', 45), activityTypeCode: 'WEX'},
  });
  assert.equal(
    monthResult('snap', '2026-10', {agency: [], partner: [jss(80)]}).status,
    'short',
  );
  const half = monthResult('snap', '2026-10', {
    agency: [],
    partner: [jss(40), wex],
  });
  assert.equal(half.status, 'short');
  assert.deepEqual(half.jobSearchNotCounted, {
    hours: 40,
    citation: '7 CFR 273.24(a)(3)(iii)',
  });
  assert.equal(
    monthResult('snap', '2026-10', {agency: [], partner: [jss(35), wex]})
      .status,
    'met',
  );
});

test('a pending exemption is counted in every month it covers', () => {
  const pendingExemption = partnerRow({
    kind: 'exemption',
    status: 'pending',
    hours: 0,
    body: {
      exemptionBasis: 'pregnant',
      appliesFrom: '2026-08-01',
      appliesThrough: null,
    },
  });
  assert.equal(
    monthResult('snap', '2026-10', {agency: [], partner: [pendingExemption]})
      .pendingPartnerRecords,
    1,
  );
});

test('SNAP: nothing found is short, and the reason says the agency checked its own data first', () => {
  const r = monthResult('snap', '2026-10', {agency: [], partner: []});
  assert.equal(r.status, 'short');
  assert.match(r.reason, /7 CFR 273\.24\(l\)/);
});

test('SNAP: an exception is exempt; a removed one is never used', () => {
  assert.equal(
    monthResult('snap', '2026-10', {
      agency: [
        agencyRow({
          month: '2026-10',
          kind: 'exemption',
          exemption_code: 'pregnant',
        }),
      ],
      partner: [],
    }).status,
    'exempt',
  );
  assert.equal(
    monthResult('snap', '2026-10', {
      agency: [
        agencyRow({
          month: '2026-10',
          kind: 'exemption',
          exemption_code: 'homeless',
        }),
      ],
      partner: [],
    }).status,
    'short',
  );
});

test('Medicaid: income at 80 times the federal minimum wage meets it', () => {
  const income = amount => ({
    agency: [
      agencyRow({
        month: '2027-03',
        program: 'medicaid',
        kind: 'income',
        monthly_income: amount,
      }),
    ],
    partner: [],
  });
  assert.equal(monthResult('medicaid', '2027-03', income(580)).status, 'met');
  assert.equal(
    monthResult('medicaid', '2027-03', income(579.99)).status,
    'short',
  );
});

test('where the shared rules hold no decision on the pause, staff are told to check for one', () => {
  const reason = (jurisdictionCode, month) =>
    monthResult('medicaid', month, {agency: [], partner: [], jurisdictionCode})
      .reason;
  assert.match(
    reason('US-IN', '2027-01'),
    /on or before June 30, 2027 \(CMS letter SMD 26-006\)\. Check whether this one does/,
  );
  assert.match(reason('US-IN', '2027-06'), /Check whether this one does/);
  assert.doesNotMatch(reason('US-IN', '2027-07'), /Check whether/);
  // Pennsylvania's choice is on file, so staff get that instead.
  assert.match(reason('US-PA', '2027-01'), /Medicaid in Pennsylvania can't/);
  assert.doesNotMatch(reason('US-PA', '2027-01'), /Check whether/);
});

test('the hours and income needed come from the shared rules for the month', () => {
  assert.equal(monthlyHoursNeeded('snap', '2026-12'), 80);
  assert.equal(monthlyHoursNeeded('medicaid', '2027-03'), 80);
  // Nebraska starts before the day the federal hours are recorded from.
  assert.equal(monthlyHoursNeeded('medicaid', '2026-05'), 80);
  assert.equal(medicaidMonthlyIncomeNeeded('2027-03'), 7.25 * 80);
  // Job search counts only under half the SNAP hours.
  assert.equal(jobSearchNote('JSS', 39), null);
  assert.match(jobSearchNote('JSS', 40), /80-hour/);
});

test('the Medicaid requirement starts on the shared date for each jurisdiction, and not a month before', () => {
  const status = (jurisdictionCode, month) =>
    monthResult('medicaid', month, {agency: [], partner: [], jurisdictionCode});
  for (const [code, before, first, words] of [
    ['US-NE', '2026-04', '2026-05', ' in Nebraska before May 1, 2026'],
    ['US-MT', '2026-06', '2026-07', ' in Montana before July 1, 2026'],
    ['US-VA', '2027-02', '2027-03', ' in Virginia before March 1, 2027'],
    ['US-AZ', '2027-03', '2027-04', ' in Arizona before April 1, 2027'],
    ['US-AK', '2027-06', '2027-07', ' in Alaska before July 1, 2027'],
    ['US-CA', '2026-12', '2027-01', ' in California before January 1, 2027'],
    [
      'US-PA-PHL',
      '2026-12',
      '2027-01',
      ' in Pennsylvania before January 1, 2027',
    ],
    ['US', '2026-12', '2027-01', ' before January 1, 2027'],
  ]) {
    const early = status(code, before);
    assert.equal(early.status, 'unknown', `${code} ${before}`);
    assert.equal(
      early.reason,
      `The Medicaid work requirement does not apply${words}.`,
    );
    assert.equal(status(code, first).status, 'short', `${code} ${first}`);
  }
  const territory = status('US-PR', '2028-01');
  assert.equal(territory.status, 'unknown');
  assert.equal(
    territory.reason,
    'The Medicaid work requirement does not apply in Puerto Rico.',
  );
});

test('a jurisdiction that paused it says coverage is protected through June 30, 2027, and the hours still count', () => {
  const result = (jurisdictionCode, month) =>
    monthResult('medicaid', month, {agency: [], partner: [], jurisdictionCode});
  for (const [code, first] of [
    ['US-PA', '2027-01'],
    ['US-VA', '2027-03'],
    ['US-NM', '2027-01'],
    ['US-DC', '2027-01'],
  ]) {
    for (const month of [first, '2027-06']) {
      const paused = result(code, month);
      assert.equal(paused.status, 'short');
      assert.equal(paused.coverageProtection.startedOnOrBefore, '2027-06-30');
      assert.match(
        paused.reason,
        /can't be denied or ended only for missing these hours when the application or renewal was started on or before June 30, 2027\.$/,
      );
    }
    assert.equal(result(code, '2027-07').coverageProtection, undefined);
    assert.doesNotMatch(result(code, '2027-07').reason, /denied/);
  }
  // The shared rules record no pause for California, and a result that is met needs no protection.
  assert.equal(result('US-CA', '2027-01').coverageProtection, undefined);
  assert.equal(
    monthResult('medicaid', '2027-01', {
      agency: [
        agencyRow({
          month: '2027-01',
          program: 'medicaid',
          kind: 'hours',
          hours: 80,
        }),
      ],
      partner: [],
      jurisdictionCode: 'US-PA',
    }).coverageProtection,
    undefined,
  );
});

test('the days to answer a notice and to ask for a hearing come from the shared rules', () => {
  // Taken to be received on day 5, then 30 days with the day of receipt as the first (42 CFR 435.558(a)(2), (c)(4)).
  const federal = medicaidNoticeResponse();
  assert.equal(federal.receivedAfterDays, 5);
  assert.equal(federal.answerWithinDays, 30);
  assert.equal(federal.lastDayAfterNotice, 34);
  // The queue and the operations report use one number, so a release that differs by jurisdiction has to fail here.
  for (const code of 'AK CA DC HI MI PA UT VA NE'.split(' '))
    assert.deepEqual(
      {...medicaidNoticeResponse(`US-${code}`), citation: federal.citation},
      federal,
      code,
    );
  // 42 CFR 431.221(d) lets a jurisdiction set fewer days for Medicaid. 7 CFR 273.15(g) does not for SNAP.
  const medicaid = hearingRequest('medicaid');
  const snap = hearingRequest('snap');
  assert.deepEqual(
    [medicaid.days, medicaid.jurisdictionMaySetFewer],
    [90, true],
  );
  assert.deepEqual([snap.days, snap.jurisdictionMaySetFewer], [90, false]);
  assert.match(medicaid.citation, /431\.221\(d\)/);
  assert.match(snap.citation, /273\.15\(g\)/);
});

test('Medicaid: a partner exclusion is excluded, half-time school is met, and it holds only within its dates', () => {
  const exemption = (basis, from, through) =>
    partnerRow({
      kind: 'exemption',
      hours: 0,
      body: {
        program: 'medicaid',
        exemptionBasis: basis,
        appliesFrom: from,
        appliesThrough: through,
      },
    });
  assert.equal(
    monthResult('medicaid', '2027-03', {
      agency: [],
      partner: [exemption('indian', '2027-01-01', null)],
    }).status,
    'excluded',
  );
  assert.equal(
    monthResult('medicaid', '2027-03', {
      agency: [],
      partner: [exemption('half_time_education', '2027-02-01', '2027-05-31')],
    }).status,
    'met',
  );
  assert.equal(
    monthResult('medicaid', '2027-06', {
      agency: [],
      partner: [exemption('half_time_education', '2027-02-01', '2027-05-31')],
    }).status,
    'short',
  );
  assert.equal(
    monthResult('snap', '2027-03', {
      agency: [],
      partner: [exemption('indian', '2027-01-01', null)],
    }).status,
    'short',
    'a Medicaid record never decides SNAP',
  );
});

test('a report covers one month, and Medicaid community service needs a contact who can confirm the hours', () => {
  const base = {
    clientCaseId: 'C-1',
    certifyingOfficialName: 'A',
    certifyingOfficialTitle: 'B',
    hoursCertified: 10,
  };
  assert.ok(
    validateActivity({
      ...base,
      activityTypeCode: 'WEX',
      activityStartDate: '2026-10-25',
      activityEndDate: '2026-11-05',
    }).some(p => p.includes('same month')),
  );
  const cs = {
    ...base,
    program: 'medicaid',
    activityTypeCode: 'community_service',
    activityStartDate: '2027-03-01',
    activityEndDate: '2027-03-31',
  };
  assert.ok(validateActivity(cs).some(p => p.includes('confirmingContact')));
  assert.deepEqual(
    validateActivity({...cs, confirmingContact: 'J. Ortiz, 555-0100'}),
    [],
  );
});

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
  await grantConsent(q, 'C-9100');
  await provisionAgencyAdmin(rawQ, {
    agencyKey: env.AGENCY_KEY,
    username: 'owner',
    displayName: 'Agency Owner',
    password: 'river lantern copper meadow',
  });
  owner = (
    await signInAgencyAdmin(q, env, {
      agencyKey: env.AGENCY_KEY,
      username: 'owner',
      password: 'river lantern copper meadow',
    })
  ).headers;
});

test('agency records are added with checks, then the month result and the case record show every source', async () => {
  const month = new Date().toISOString().slice(0, 7);
  assert.equal(
    (
      await call('POST', '/v1/staff/cases/C-9100/agency-records', {
        month,
        kind: 'hours',
        hours: 30,
        source: '',
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await call('POST', '/v1/staff/cases/C-9100/agency-records', {
        month,
        kind: 'income',
        program: 'snap',
        monthlyIncome: 900,
        source: 'Wages',
      })
    ).status,
    422,
  );
  const added = await call('POST', '/v1/staff/cases/C-9100/agency-records', {
    month,
    kind: 'hours',
    hours: 30,
    source: 'State wage records (SWICA)',
  });
  assert.equal(added.status, 201);

  const eastside = signerFor(
    DEMO_PARTNERS.find(p => p.name.startsWith('Eastside')).privateKey,
  );
  const sent = await partnerCall(
    q,
    env,
    eastside,
    'POST',
    '/v1/activity-certifications',
    {
      clientCaseId: 'C-9100',
      activityTypeCode: 'WEX',
      hoursCertified: 50,
      activityStartDate: `${month}-01`,
      activityEndDate: `${month}-02`,
      certifyingOfficialName: 'A',
      certifyingOfficialTitle: 'B',
    },
  );
  assert.equal(sent.status, 201);
  let snap = (await call('GET', '/v1/staff/cases/C-9100/months')).body.months
    .find(m => m.month === month)
    .results.find(r => r.program === 'snap');
  assert.equal(snap.status, 'short', 'a pending report does not count');
  assert.equal(snap.pendingPartnerRecords, 1);
  assert.equal(
    (
      await call('POST', `/v1/staff/submissions/${sent.body.id}/decision`, {
        decision: 'approve',
      })
    ).status,
    200,
  );
  snap = (await call('GET', '/v1/staff/cases/C-9100/months')).body.months
    .find(m => m.month === month)
    .results.find(r => r.program === 'snap');
  assert.equal(snap.status, 'met');
  assert.deepEqual(
    snap.sourcesChecked.map(s => s.ids),
    [[added.body.id], [sent.body.id]],
  );

  const record = await call(
    'GET',
    `/v1/staff/cases/C-9100/months/${month}/record`,
  );
  assert.equal(record.status, 200);
  assert.equal(record.body.partnerRecords[0].id, sent.body.id);
  assert.ok(
    record.body.partnerRecords[0].signature &&
      record.body.partnerRecords[0].keyFingerprint === eastside.keyid,
  );
  assert.ok(record.body.consents.length > 0);
  assert.ok(record.body.auditEntries.some(e => e.action === 'REPORT_APPROVED'));
  assert.ok(
    (await q("select 1 from audit_log where action = 'CASE_RECORD_EXPORTED'"))
      .length,
  );
  assert.equal(
    (await call('GET', '/v1/staff/cases/C-9100/months/2027-13/record')).status,
    422,
  );
});

test('a case is judged by its own jurisdiction, in the month list, case record, notice and operations report', async () => {
  await q(
    `insert into tracked_cases (case_id, jurisdiction) values
       ('C-9201', 'US-NE'), ('C-9202', 'US-AK'), ('C-9203', 'US-VA')`,
  );
  // C-9204 has no tracked jurisdiction of its own, so its eligibility profile gives it.
  await q(
    "insert into tracked_cases (case_id, jurisdiction) values ('C-9204', 'Demo County')",
  );
  await call('PUT', '/v1/staff/cases/C-9204/eligibility-profile', {
    jurisdictionCode: 'US-AK',
  });
  const medicaid = async (caseId, month) =>
    (
      await call('GET', `/v1/staff/cases/${caseId}/months/${month}/record`)
    ).body.results.find(r => r.program === 'medicaid');
  assert.equal((await medicaid('C-9201', '2026-04')).status, 'unknown');
  assert.equal((await medicaid('C-9201', '2026-05')).status, 'short');
  for (const caseId of ['C-9202', 'C-9204']) {
    assert.equal((await medicaid(caseId, '2027-06')).status, 'unknown');
    assert.equal((await medicaid(caseId, '2027-07')).status, 'short');
  }
  const protectedMonth = await medicaid('C-9203', '2027-06');
  assert.equal(
    protectedMonth.coverageProtection.startedOnOrBefore,
    '2027-06-30',
  );

  const notice = async (caseId, month) =>
    (
      await call(
        'GET',
        `/v1/staff/cases/${caseId}/months/${month}/notice-preview`,
        null,
        owner,
        {program: 'medicaid'},
      )
    ).body.notice;
  assert.match(
    (await notice('C-9203', '2027-06')).bodyText,
    /Your coverage: Medicaid in Virginia can't be denied or ended only for missing these hours/,
  );
  assert.doesNotMatch(
    (await notice('C-9203', '2027-07')).bodyText,
    /Your coverage/,
  );
  assert.match(
    (await notice('C-9202', '2027-06')).bodyText,
    /does not apply in Alaska before July 1, 2027/,
  );

  const counts = async month =>
    (
      await call('GET', '/v1/staff/reporting', null, owner, {month})
    ).body.byProgram.find(p => p.program === 'medicaid').resolution;
  const june = await counts('2027-06');
  const july = await counts('2027-07');
  assert.equal(june.unknown, 2);
  assert.equal(july.unknown, 0);
  assert.equal(july.actionNeeded, june.actionNeeded + 2);
});

test('staff see only their programs in results, records and agency records', async () => {
  const made = await call('POST', '/v1/staff/users', {
    username: 'snap.only',
    displayName: 'SNAP Reviewer',
    email: 'snap.only@example.gov',
    role: 'caseworker',
    programs: ['snap'],
  });
  assert.equal(made.status, 201);
  const cookie = (
    await signInStaffForTest(q, {
      agencyKey: env.AGENCY_KEY,
      username: 'snap.only',
    })
  ).headers;
  await call('POST', '/v1/staff/cases/C-9101/agency-records', {
    month: '2027-03',
    program: 'medicaid',
    kind: 'income',
    monthlyIncome: 900,
    source: 'Wages',
  });
  const months = (
    await call('GET', '/v1/staff/cases/C-9101/months', null, cookie)
  ).body;
  assert.deepEqual(months.programs, ['snap']);
  assert.ok(
    months.months.every(m => m.results.every(r => r.program === 'snap')),
  );
  assert.equal(
    (await call('GET', '/v1/staff/cases/C-9101/agency-records', null, cookie))
      .body.records.length,
    0,
  );
  assert.equal(
    (
      await call(
        'POST',
        '/v1/staff/cases/C-9101/agency-records',
        {
          month: '2027-03',
          program: 'medicaid',
          kind: 'income',
          monthlyIncome: 900,
          source: 'Wages',
        },
        cookie,
      )
    ).status,
    403,
  );
  // A record with no program counts for both, so a SNAP-only worker cannot add one.
  assert.equal(
    (
      await call(
        'POST',
        '/v1/staff/cases/C-9101/agency-records',
        {
          month: '2027-03',
          kind: 'exemption',
          exemptionCode: 'indian',
          source: 'Tribal enrollment',
        },
        cookie,
      )
    ).status,
    403,
  );
  // A month that holds only a Medicaid record is not shown to a SNAP-only worker.
  const lastMonth = new Date(
    Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1),
  )
    .toISOString()
    .slice(0, 7);
  await call('POST', '/v1/staff/cases/C-9102/agency-records', {
    month: lastMonth,
    program: 'medicaid',
    kind: 'income',
    monthlyIncome: 900,
    source: 'Wages',
  });
  assert.ok(
    !(
      await call('GET', '/v1/staff/cases/C-9102/months', null, cookie)
    ).body.months.some(m => m.month === lastMonth),
  );
  assert.ok(
    (await call('GET', '/v1/staff/cases/C-9102/months')).body.months.some(
      m => m.month === lastMonth,
    ),
    'the owner, who reviews both, sees it',
  );
  // The case record holds the audit entries of the agency records it lists.
  const record = await call(
    'GET',
    `/v1/staff/cases/C-9102/months/${lastMonth}/record`,
  );
  assert.ok(
    record.body.auditEntries.some(e => e.action === 'AGENCY_RECORD_ADDED'),
  );
});
