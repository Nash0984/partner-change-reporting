// Operations reporting, plain-language client notices, contact preferences, zero-dependency
// Telnyx/Resend/Lob delivery adapters, and resident portal verification status & notice history.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { handle } from '../src/partner-reporting/routes.js';
import { resetDemo, DEMO_PARTNERS } from '../src/partner-reporting/store.js';
import { setBreachRangeLookup } from '../src/partner-reporting/staff-accounts.js';
import { PRIVACY_SAFE_SMS_TEXT } from '../src/partner-reporting/notices.js';
import { signerFor, partnerCall } from './partner-request.js';

setBreachRangeLookup(async () => '');

const baseEnv = {
  OWNER_SETUP_CODE: 'owner-setup-code-for-tests-0123456789abcdef',
  PUBLIC_ORIGIN: 'https://reports.example.gov',
};

let q;
let ownerCookie;
let snapOnlyCookie;
let medicaidOnlyCookie;

function call(method, path, body = null, headers = ownerCookie, query = {}, envOverride = {}) {
  return handle(
    { method, path, query, body, rawBody: '', headers, ip: '10.30.0.1' },
    q,
    { ...baseEnv, ...envOverride },
  );
}

async function createStaffSession(username, displayName, programs) {
  const created = await call('POST', '/v1/staff/users', {
    username,
    displayName,
    role: 'caseworker',
    programs,
  });
  assert.equal(created.status, 201);
  const signIn = await handle(
    {
      method: 'POST',
      path: '/v1/staff/sign-in',
      query: {},
      body: { username, password: created.body.temporaryPassword },
      rawBody: '',
      headers: {},
      ip: '10.30.0.2',
    },
    q,
    baseEnv,
  );
  assert.equal(signIn.status, 200);
  const cookie = { cookie: signIn.headers['Set-Cookie'].split(';')[0] };
  const changed = await handle(
    {
      method: 'POST',
      path: '/v1/staff/password',
      query: {},
      body: {
        currentPassword: created.body.temporaryPassword,
        newPassword: 'correct horse battery staple extra words',
      },
      rawBody: '',
      headers: cookie,
      ip: '10.30.0.2',
    },
    q,
    baseEnv,
  );
  assert.equal(changed.status, 200);
  return cookie;
}

before(async () => {
  const db = new PGlite();
  q = (text, params = []) => db.query(text, params).then((r) => r.rows);
  await resetDemo(q);

  const setup = await handle(
    {
      method: 'POST',
      path: '/v1/staff/owner-setup',
      query: {},
      body: {
        code: baseEnv.OWNER_SETUP_CODE,
        username: 'opsadmin',
        displayName: 'Operations Admin',
        password: 'amber river cedar stone meadow',
      },
      rawBody: '',
      headers: {},
      ip: '10.30.0.1',
    },
    q,
    baseEnv,
  );
  assert.equal(setup.status, 201);
  ownerCookie = { cookie: setup.headers['Set-Cookie'].split(';')[0] };
  snapOnlyCookie = await createStaffSession('snapworker', 'SNAP Worker', ['snap']);
  medicaidOnlyCookie = await createStaffSession('medworker', 'Medicaid Worker', ['medicaid']);
});

test('operations reporting is program-scoped, aggregates verification rates, backlog impact, and Medicaid deadlines', async () => {
  // C-1001: SNAP resolved by agency hours alone in 2027-03.
  const a1 = await call('POST', '/v1/staff/cases/C-1001/agency-records', {
    month: '2027-03',
    program: 'snap',
    kind: 'hours',
    hours: 80,
    source: 'State wage records (SWICA)',
  });
  assert.equal(a1.status, 201);

  // C-1002: SNAP has 40 agency hours + 40 pending partner hours (would resolve shortfall if approved).
  const a2 = await call('POST', '/v1/staff/cases/C-1002/agency-records', {
    month: '2027-03',
    program: 'snap',
    kind: 'hours',
    hours: 40,
    source: 'State wage records (SWICA)',
  });
  assert.equal(a2.status, 201);

  const signer = signerFor(DEMO_PARTNERS[0].privateKey);
  const p1 = await partnerCall(q, baseEnv, signer, 'POST', '/v1/activity-certifications', {
    clientCaseId: 'C-1002',
    activityTypeCode: 'WEX',
    hoursCertified: 40,
    activityStartDate: '2027-03-01',
    activityEndDate: '2027-03-31',
    certifyingOfficialName: 'Pat Supervisor',
    certifyingOfficialTitle: 'Coordinator',
  });
  assert.equal(p1.status, 201);

  // C-1001 also gets a redundant pending SNAP report (already resolved by agency).
  const p2 = await partnerCall(q, baseEnv, signer, 'POST', '/v1/activity-certifications', {
    clientCaseId: 'C-1001',
    activityTypeCode: 'WEX',
    hoursCertified: 20,
    activityStartDate: '2027-03-01',
    activityEndDate: '2027-03-31',
    certifyingOfficialName: 'Pat Supervisor',
    certifyingOfficialTitle: 'Coordinator',
  });
  assert.equal(p2.status, 201);

  // C-1003: Medicaid resolved by agency income ($600 >= $580) in 2027-03.
  const a3 = await call('POST', '/v1/staff/cases/C-1003/agency-records', {
    month: '2027-03',
    program: 'medicaid',
    kind: 'income',
    monthlyIncome: 600,
    source: 'State wage records (SWICA)',
  });
  assert.equal(a3.status, 201);

  // Admin with both programs sees both SNAP and Medicaid plus C-1002's Medicaid deadline.
  const both = await call('GET', '/v1/staff/reporting', null, ownerCookie, { month: '2027-03' });
  assert.equal(both.status, 200);
  assert.equal(both.body.trackedCaseCount, 3);
  assert.equal(both.body.byProgram.length, 2);

  const snap = both.body.byProgram.find((p) => p.program === 'snap');
  assert.equal(snap.resolution.agencyOnly, 1);
  assert.equal(snap.resolution.agencyAndPartner, 0);
  assert.equal(snap.resolution.actionNeeded, 2);
  assert.equal(snap.administrativeVerificationRate, 33.3);
  assert.equal(snap.byReason.agency_hours, 1);
  assert.equal(snap.byReason.shortfall, 2);
  assert.equal(snap.pendingReviewImpact.pendingReports, 2);
  assert.equal(snap.pendingReviewImpact.wouldResolveShortfall, 1);
  assert.equal(snap.pendingReviewImpact.redundantWithAgency, 1);

  const medicaid = both.body.byProgram.find((p) => p.program === 'medicaid');
  assert.equal(medicaid.resolution.agencyOnly, 1);
  assert.equal(medicaid.byReason.agency_income, 1);
  assert.equal(both.body.upcomingDeadlines.length, 1);
  assert.equal(both.body.upcomingDeadlines[0].caseId, 'C-1002');
  // 42 CFR 435.558(a)(2), (c)(4): 5-day presumed receipt + 30-day response period starting on receipt day = notice date + 34 days.
  const expectedDue = (await q(`select (noncompliance_notice_date + 34)::text as due from tracked_cases where case_id = 'C-1002'`))[0].due;
  assert.equal(both.body.upcomingDeadlines[0].responseDue, expectedDue);

  // Program isolation: SNAP-only worker sees only SNAP and no Medicaid deadlines.
  const snapOnly = await call('GET', '/v1/staff/reporting', null, snapOnlyCookie, { month: '2027-03' });
  assert.equal(snapOnly.status, 200);
  assert.deepEqual(snapOnly.body.programs, ['snap']);
  assert.equal(snapOnly.body.byProgram.length, 1);
  assert.equal(snapOnly.body.byProgram[0].program, 'snap');
  assert.deepEqual(snapOnly.body.upcomingDeadlines, []);

  // Medicaid-only worker sees only Medicaid and Medicaid deadlines.
  const medOnly = await call('GET', '/v1/staff/reporting', null, medicaidOnlyCookie, { month: '2027-03' });
  assert.equal(medOnly.status, 200);
  assert.deepEqual(medOnly.body.programs, ['medicaid']);
  assert.equal(medOnly.body.byProgram.length, 1);
  assert.equal(medOnly.body.upcomingDeadlines.length, 1);

  // Bad month rejected with 422.
  const bad = await call('GET', '/v1/staff/reporting', null, ownerCookie, { month: '2027-13' });
  assert.equal(bad.status, 422);
});

test('contact preferences validate inputs, keep PII out of audit log, and stay private from partners', async () => {
  // Missing phone when smsEnabled is true -> 422
  const invalid = await call('POST', '/v1/staff/cases/C-1001/contact-preferences', {
    smsEnabled: true,
    smsPhone: 'not-a-phone',
  });
  assert.equal(invalid.status, 422);

  // Save valid preferences across SMS, email, and mail.
  const saved = await call('POST', '/v1/staff/cases/C-1001/contact-preferences', {
    smsEnabled: true,
    smsPhone: '(215) 555-0142',
    emailEnabled: true,
    emailAddress: 'resident.test@example.org',
    mailEnabled: true,
    mailAddress: {
      name: 'Jordan Resident',
      addressLine1: '123 Market St',
      addressLine2: 'Apt 4B',
      city: 'Philadelphia',
      state: 'pa',
      zip: '19107',
    },
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.preferences.smsPhone, '+12155550142');
  assert.equal(saved.body.preferences.mailAddress.state, 'PA');

  // Audit log must never contain phone, email, or street address.
  const auditRows = await q(
    `select detail from audit_log where action = 'CONTACT_PREFERENCES_UPDATED' order by id desc limit 1`,
  );
  assert.equal(auditRows.length, 1);
  const serialized = JSON.stringify(auditRows[0].detail);
  assert.doesNotMatch(serialized, /2155550142|resident\.test@example\.org|123 Market St|Jordan Resident/);
  assert.deepEqual(auditRows[0].detail.channelsEnabled, ['sms', 'email', 'mail']);

  // Partner compliance response never exposes contact details.
  const signer = signerFor(DEMO_PARTNERS[0].privateKey);
  const comp = await partnerCall(q, baseEnv, signer, 'GET', '/v1/cases/C-1001/compliance');
  assert.equal(comp.status, 200);
  const compText = JSON.stringify(comp.body);
  assert.doesNotMatch(compText, /2155550142|resident\.test@example\.org|123 Market St/);
});

test('plain-language notice preview enforces program access and privacy-safe SMS content', async () => {
  // SNAP-only worker cannot preview a Medicaid notice.
  const forbidden = await call(
    'GET',
    '/v1/staff/cases/C-1001/months/2027-03/notice-preview',
    null,
    snapOnlyCookie,
    { program: 'medicaid' },
  );
  assert.equal(forbidden.status, 403);

  // Verified SNAP month says no extra paperwork needed and keeps SMS strictly generic.
  const preview = await call(
    'GET',
    '/v1/staff/cases/C-1001/months/2027-03/notice-preview',
    null,
    snapOnlyCookie,
    { program: 'snap' },
  );
  assert.equal(preview.status, 200);
  assert.equal(preview.body.notice.actionNeeded, false);
  assert.match(preview.body.notice.subject, /no extra paperwork needed/i);
  assert.match(preview.body.notice.bodyText, /eligibility worker makes official benefit decisions/i);
  assert.equal(preview.body.notice.smsText, PRIVACY_SAFE_SMS_TEXT);
  assert.doesNotMatch(preview.body.notice.smsText, /SNAP|Medicaid|C-1001|hours|exemption|medical/i);
});

test('outbound delivery adapters handle mocked Telnyx/Resend/Lob success, Telnyx opt-out, and unconfigured providers', async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    const parsed = JSON.parse(init.body);
    calls.push({ url, auth: init.headers.Authorization, body: parsed });
    if (url === 'https://api.telnyx.com/v2/messages') {
      return new Response(JSON.stringify({ data: { id: 'telnyx-msg-101' } }), { status: 200 });
    }
    if (url === 'https://api.resend.com/emails') {
      return new Response(JSON.stringify({ id: 'resend-msg-202' }), { status: 200 });
    }
    if (url === 'https://api.lob.com/v1/letters') {
      return new Response(JSON.stringify({ id: 'ltr_lob_303' }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };

  const configuredEnv = {
    TELNYX_API_KEY: 'test-telnyx-key',
    TELNYX_FROM_NUMBER: '+12155550199',
    RESEND_API_KEY: 'test-resend-key',
    RESEND_FROM_EMAIL: 'notices@agency.example.gov',
    LOB_API_KEY: 'test-lob-key',
    LOB_FROM_NAME: 'Benefits Agency',
    LOB_FROM_ADDRESS_LINE1: '100 Agency Plaza',
    LOB_FROM_CITY: 'Philadelphia',
    LOB_FROM_STATE: 'PA',
    LOB_FROM_ZIP: '19107',
    __fetch: mockFetch,
  };

  const sent = await call(
    'POST',
    '/v1/staff/cases/C-1001/months/2027-03/notices',
    { program: 'snap' },
    ownerCookie,
    {},
    configuredEnv,
  );
  assert.equal(sent.status, 201);
  assert.equal(calls.length, 3);
  const byCh = Object.fromEntries(sent.body.notice.deliveries.map((d) => [d.channel, d]));
  assert.equal(byCh.sms.provider, 'telnyx');
  assert.equal(byCh.sms.status, 'queued');
  assert.equal(byCh.sms.providerMessageId, 'telnyx-msg-101');
  assert.equal(byCh.email.provider, 'resend');
  assert.equal(byCh.email.status, 'sent');
  assert.equal(byCh.email.providerMessageId, 'resend-msg-202');
  assert.equal(byCh.mail.provider, 'lob');
  assert.equal(byCh.mail.status, 'queued');
  assert.equal(byCh.mail.providerMessageId, 'ltr_lob_303');

  // Verify Telnyx received only generic privacy-safe SMS text.
  const smsCall = calls.find((c) => c.url.includes('telnyx'));
  assert.equal(smsCall.body.text, PRIVACY_SAFE_SMS_TEXT);

  // Telnyx STOP opt-out (40300) is recorded cleanly as OPTED_OUT.
  const optOutFetch = async () =>
    new Response(JSON.stringify({ errors: [{ code: '40300', title: 'Blocked due to STOP message' }] }), { status: 403 });
  const optOut = await call(
    'POST',
    '/v1/staff/cases/C-1001/months/2027-03/notices',
    { program: 'snap', channels: ['sms'] },
    ownerCookie,
    {},
    { TELNYX_API_KEY: 'k', TELNYX_FROM_NUMBER: '+12155550199', __fetch: optOutFetch },
  );
  assert.equal(optOut.status, 201);
  assert.equal(optOut.body.notice.deliveries[0].status, 'failed');
  assert.equal(optOut.body.notice.deliveries[0].errorCode, 'OPTED_OUT');

  // Unconfigured providers make zero network calls and record "unconfigured".
  let networkTouched = false;
  const unconfigured = await call(
    'POST',
    '/v1/staff/cases/C-1001/months/2027-03/notices',
    { program: 'snap' },
    ownerCookie,
    {},
    { __fetch: async () => { networkTouched = true; throw new Error('should not fetch'); } },
  );
  assert.equal(unconfigured.status, 201);
  assert.equal(networkTouched, false);
  assert.ok(unconfigured.body.notice.deliveries.every((d) => d.status === 'unconfigured'));
});

test('approving a partner report that resolves a shortfall automatically triggers a client notice', async () => {
  // Enable email for C-1002 (no secrets configured, so delivery records as unconfigured cleanly).
  const pref = await call('POST', '/v1/staff/cases/C-1002/contact-preferences', {
    emailEnabled: true,
    emailAddress: 'c1002@example.org',
  });
  assert.equal(pref.status, 200);

  // Find C-1002's pending 40-hour SNAP report in the queue (created in the first test).
  const queue = await call('GET', '/v1/staff/queue');
  const pending = queue.body.items.find((i) => i.clientCaseId === 'C-1002' && i.status === 'pending');
  assert.ok(pending);
  assert.equal(pending.monthlyVerification.approvalEffect, 'would_resolve_shortfall');

  const decided = await call('POST', `/v1/staff/submissions/${pending.id}/decision`, {
    decision: 'approve',
    notes: 'Verified hours',
  });
  assert.equal(decided.status, 200);
  assert.ok(decided.body.noticeId);
  assert.equal(decided.body.noticeDeliveries.length, 1);
  assert.equal(decided.body.noticeDeliveries[0].channel, 'email');
  assert.equal(decided.body.noticeDeliveries[0].status, 'unconfigured');
});

test('signed-in resident on consent portal sees own verification status and notice history', async () => {
  // Unauthenticated calls are rejected with 401.
  const unauthStatus = await call('GET', '/v1/person/verification-status', null, {});
  assert.equal(unauthStatus.status, 401);
  const unauthNotices = await call('GET', '/v1/person/notices', null, {});
  assert.equal(unauthNotices.status, 401);

  // Issue one-time code for C-1001 and sign in as resident.
  const issued = await call('POST', '/v1/staff/people/C-1001/access-code');
  assert.equal(issued.status, 201);
  const signedIn = await handle(
    {
      method: 'POST',
      path: '/v1/person/sign-in',
      query: {},
      body: { caseId: 'C-1001', code: issued.body.code },
      rawBody: '',
      headers: {},
      ip: '10.30.0.5',
    },
    q,
    baseEnv,
  );
  assert.equal(signedIn.status, 200);
  const personCookie = { cookie: signedIn.headers['Set-Cookie'].split(';')[0] };

  // Add a current-month SNAP agency record for C-1001 so it appears in the resident's 24-month window.
  const currentMonth = new Date().toISOString().slice(0, 7);
  const currentRec = await call('POST', '/v1/staff/cases/C-1001/agency-records', {
    month: currentMonth,
    program: 'snap',
    kind: 'hours',
    hours: 80,
    source: 'State wage records (SWICA)',
  });
  assert.equal(currentRec.status, 201);

  const statusRes = await call('GET', '/v1/person/verification-status', null, personCookie);
  assert.equal(statusRes.status, 200);
  assert.equal(statusRes.body.caseId, 'C-1001');
  const shown = statusRes.body.months.find((m) => m.month === currentMonth);
  assert.ok(shown);
  const snapMonth = shown.results.find((r) => r.program === 'snap');
  assert.equal(snapMonth.status, 'met');
  assert.equal(snapMonth.actionNeeded, false);
  assert.match(snapMonth.headline, /no extra paperwork needed/i);

  const noticesRes = await call('GET', '/v1/person/notices', null, personCookie);
  assert.equal(noticesRes.status, 200);
  assert.equal(noticesRes.body.caseId, 'C-1001');
  assert.ok(noticesRes.body.notices.length >= 1);
  assert.equal(noticesRes.body.notices[0].caseId, undefined); // resident response omits redundant internal fields
  assert.ok(Array.isArray(noticesRes.body.notices[0].deliveries));
});

test('OpenAPI 3.1 spec documents reporting, contact preferences, notices, and resident status endpoints', async () => {
  const spec = await call('GET', '/openapi.json', null, {});
  assert.equal(spec.status, 200);
  for (const p of [
    '/v1/staff/reporting',
    '/v1/staff/cases/{caseId}/contact-preferences',
    '/v1/staff/cases/{caseId}/months/{month}/notice-preview',
    '/v1/staff/cases/{caseId}/months/{month}/notices',
    '/v1/staff/cases/{caseId}/notices',
    '/v1/person/verification-status',
    '/v1/person/notices',
  ]) {
    assert.ok(spec.body.paths[p], `OpenAPI spec missing ${p}`);
  }
});
