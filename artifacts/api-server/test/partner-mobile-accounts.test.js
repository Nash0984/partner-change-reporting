import {test, before} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {createApp} from '../src/app.ts';
import {handle} from '../src/partner-reporting/routes.js';
import {DEMO_PARTNERS, ensureSchema} from '../src/partner-reporting/store.js';
import {createStaffAuth} from '../src/partner-reporting/better-auth.js';
import {
  DEFAULT_TEST_AGENCY,
  provisionAgencyAdmin,
  provisionTestAgency,
  signInAgencyAdmin,
} from './agency-fixture.js';
import {grantConsent} from './partner-request.js';

const ACTIVE_PASSWORD = 'quiet orchard ladder stone';
const ADMIN_PASSWORD = 'river lantern copper meadow';
let q;
let wholeDatabase;
let auth;
let env;
let admin;
let nextIp = 1;
let partnerIds;
const TYPING = 'Typing Workforce Center';
const sentLinks = [];

function createPglitePool(pg) {
  const wrapClient = () => ({
    query: (text, params) => pg.query(text, params),
    release: () => {},
  });
  return {
    query: (text, params) => pg.query(text, params),
    connect: async () => wrapClient(),
    end: async () => {},
    on: () => {},
  };
}

function call(method, path, {body = null, headers = {}, query = {}} = {}) {
  return handle(
    {
      method,
      path,
      body,
      headers,
      query,
      ip: `198.51.100.${nextIp++}`,
      agencyKey: env.AGENCY_KEY,
    },
    q,
    env,
  );
}

async function createAccount(partnerId, username, email) {
  return call('POST', `/v1/staff/partners/${partnerId}/users`, {
    body: {
      username,
      displayName: `${username} User`,
      email: email || `${username}@partner.example.org`,
    },
    headers: admin.headers,
  });
}

function partnerHeaders(token) {
  return {authorization: `Bearer ${token}`};
}

async function activatePartnerAccount(partnerId, username) {
  const email = `${username}@partner.example.org`;
  const created = await createAccount(partnerId, username, email);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.temporaryPassword, undefined);
  assert.equal(created.body.inviteSent, true);

  // Register via Better Auth using the invited email (open sign-up is closed to uninvited emails).
  await auth.api.signUpEmail({
    body: {
      name: `${username} User`,
      email,
      password: ACTIVE_PASSWORD,
    },
  });

  // Sign in via Better Auth bearer plugin to obtain a mobile session token.
  const signedIn = await auth.api.signInEmail({
    body: {email, password: ACTIVE_PASSWORD},
    asResponse: true,
  });
  const token = signedIn.headers.get('set-auth-token');
  assert.ok(token, 'Better Auth should issue a bearer token');
  return {created, email, token};
}

before(async () => {
  const pg = new PGlite();
  const rawQuery = async (text, params = []) =>
    (await pg.query(text, params)).rows;
  rawQuery.tx = statements =>
    pg.transaction(async tx => {
      const output = [];
      for (const [text, params] of statements)
        output.push((await tx.query(text, params)).rows);
      return output;
    });
  await ensureSchema(rawQuery);
  rawQuery.pool = createPglitePool(pg);
  wholeDatabase = rawQuery;
  ({agencyQuery: q} = await provisionTestAgency(rawQuery));

  auth = createStaffAuth({
    pool: createPglitePool(pg),
    query: rawQuery,
    env: {
      NODE_ENV: 'test',
      SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
      OWNER_SETUP_CODE: 'test-only-owner-setup-code',
      PUBLIC_ORIGIN: 'https://agency.example.test',
    },
    sendMagicLink: async ({email, url}) => {
      sentLinks.push({email, url});
    },
  });

  // Create platform owner so open sign-up closes and only invited staff/partners may register.
  await auth.api.signUpEmail({
    body: {
      name: 'Platform Owner',
      email: 'owner@platform.example.org',
      password: ADMIN_PASSWORD,
    },
    headers: new Headers({
      'x-owner-setup-code': 'test-only-owner-setup-code',
    }),
  });

  env = {
    PUBLIC_ORIGIN: 'https://agency.example.test',
    AGENCY_KEY: DEFAULT_TEST_AGENCY.agencyKey,
    betterAuth: auth,
  };

  await provisionAgencyAdmin(rawQuery, {
    agencyKey: env.AGENCY_KEY,
    username: 'agency.owner',
    displayName: 'Agency Owner',
    password: ADMIN_PASSWORD,
  });
  admin = await signInAgencyAdmin(q, env, {
    username: 'agency.owner',
    password: ADMIN_PASSWORD,
  });
  partnerIds = Object.fromEntries(
    (
      await q('select id, name from partners where name = any($1::text[])', [
        DEMO_PARTNERS.slice(0, 2).map(partner => partner.name),
      ])
    ).map(row => [row.name, row.id]),
  );
  await addTypingPartner();
});

// An organization with no computer system, so it has no key. Its people type their reports.
async function addTypingPartner() {
  const added = await call('POST', '/v1/staff/partners', {
    headers: admin.headers,
    body: {name: TYPING, partnerType: 'employer', dataSharingAgreement: true},
  });
  assert.equal(added.status, 201, JSON.stringify(added.body));
  assert.equal(added.body.key, null);
  partnerIds[TYPING] = added.body.partner.id;
  const approved = await call(
    'POST',
    `/v1/staff/partners/${partnerIds[TYPING]}/approve`,
    {headers: admin.headers, body: {reason: 'Checked'}},
  );
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
}

test('partner invite sends Better Auth magic link, authenticates via bearer session, and reads only status fields', async () => {
  const partnerId = partnerIds['Eastside Workforce Center'];
  const missingEmail = await call(
    'POST',
    `/v1/staff/partners/${partnerId}/users`,
    {
      body: {username: 'no.email', displayName: 'No Email'},
      headers: admin.headers,
    },
  );
  assert.equal(missingEmail.status, 422);

  const {created, email, token} = await activatePartnerAccount(
    partnerId,
    'east.mobile',
  );
  assert.equal(created.body.user.email, email);
  assert.ok(
    sentLinks.some(item => item.email === email),
    'Magic-link invitation should be sent to the invited partner email',
  );

  const listed = await call('GET', `/v1/staff/partners/${partnerId}/users`, {
    headers: admin.headers,
  });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.users[0].username, 'east.mobile');
  assert.equal(listed.body.users[0].email, email);
  assert.equal('temporaryPassword' in listed.body.users[0], false);
  assert.equal('passwordHash' in listed.body.users[0], false);

  const session = await call('GET', '/v1/partner/mobile/session', {
    headers: partnerHeaders(token),
  });
  assert.equal(session.status, 200, JSON.stringify(session.body));
  assert.equal(session.body.user.username, 'east.mobile');
  assert.equal(session.body.user.email, email);
  assert.equal(session.body.user.organization, 'Eastside Workforce Center');

  await grantConsent(q, 'C-7100', ['Eastside Workforce Center']);
  await q(
    `insert into submissions
       (partner_id, kind, case_id, body, hours, citation, status, report_id)
     values ($1, 'activity', 'C-7100', '{"program":"snap"}', 12,
             'test citation', 'pending', 'mobile-report-1')`,
    [partnerId],
  );
  const statuses = await call('GET', '/v1/partner/mobile/submissions', {
    headers: partnerHeaders(token),
    query: {caseId: 'C-7100'},
  });
  assert.equal(statuses.status, 200, JSON.stringify(statuses.body));
  assert.equal(statuses.body.reports.length, 1);
  assert.equal(statuses.body.reports[0].status, 'pending');
  assert.equal(statuses.body.reports[0].reportId, 'mobile-report-1');
  assert.equal('report' in statuses.body.reports[0], false);
  assert.equal('body' in statuses.body.reports[0], false);

  // Legacy password routes are gone.
  assert.equal(
    (
      await call('POST', '/v1/partner/mobile/sign-in', {
        body: {username: 'east.mobile', password: ACTIVE_PASSWORD},
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await call('POST', '/v1/partner/mobile/password', {
        headers: partnerHeaders(token),
        body: {currentPassword: ACTIVE_PASSWORD, newPassword: ADMIN_PASSWORD},
      })
    ).status,
    404,
  );

  // Sign out revokes the Better Auth session.
  const signedOut = await call('POST', '/v1/partner/mobile/sign-out', {
    headers: partnerHeaders(token),
  });
  assert.equal(signedOut.status, 200);
  assert.equal(
    (
      await call('GET', '/v1/partner/mobile/session', {
        headers: partnerHeaders(token),
      })
    ).status,
    401,
  );
});

test('partner account status lookup cannot show another organization reports', async () => {
  const eastside = partnerIds['Eastside Workforce Center'];
  const lakeshore = partnerIds['Lakeshore Job Club'];
  await grantConsent(q, 'C-7101', [
    'Eastside Workforce Center',
    'Lakeshore Job Club',
  ]);
  await q(
    `insert into submissions
       (partner_id, kind, case_id, body, hours, citation, status, report_id)
     values
       ($1, 'activity', 'C-7101', '{"program":"snap"}', 10, 'test', 'approved', 'east-report'),
       ($2, 'exemption', 'C-7101', '{"program":"snap"}', 0, 'test', 'returned', 'lake-report')`,
    [eastside, lakeshore],
  );

  const {token: eastToken} = await activatePartnerAccount(
    eastside,
    'east.read',
  );
  const {token: lakeToken} = await activatePartnerAccount(
    lakeshore,
    'lake.read',
  );
  const eastRows = await call('GET', '/v1/partner/mobile/submissions', {
    headers: partnerHeaders(eastToken),
    query: {caseId: 'C-7101'},
  });
  const lakeRows = await call('GET', '/v1/partner/mobile/submissions', {
    headers: partnerHeaders(lakeToken),
    query: {caseId: 'C-7101'},
  });
  assert.deepEqual(
    eastRows.body.reports.map(report => report.reportId),
    ['east-report'],
  );
  assert.deepEqual(
    lakeRows.body.reports.map(report => report.reportId),
    ['lake-report'],
  );
});

test('turning off a partner account revokes Better Auth sessions and turning on returns no temporary password', async () => {
  const partnerId = partnerIds['Eastside Workforce Center'];
  const {email, token} = await activatePartnerAccount(partnerId, 'east.status');
  const headers = admin.headers;

  const turnedOff = await call(
    'POST',
    `/v1/staff/partners/${partnerId}/users/east.status/status`,
    {headers, body: {active: false}},
  );
  assert.equal(turnedOff.status, 200);
  assert.equal(turnedOff.body.user.status, 'turned off');
  assert.equal(
    (
      await call('GET', '/v1/partner/mobile/session', {
        headers: partnerHeaders(token),
      })
    ).status,
    401,
  );

  const turnedOn = await call(
    'POST',
    `/v1/staff/partners/${partnerId}/users/east.status/status`,
    {headers, body: {active: true}},
  );
  assert.equal(turnedOn.status, 200);
  assert.equal(turnedOn.body.temporaryPassword, undefined);
  assert.equal(
    (
      await call(
        'POST',
        `/v1/staff/partners/${partnerId}/users/east.status/status`,
        {headers, body: {active: true}},
      )
    ).status,
    409,
  );

  // Re-enabled partner can sign in again with Better Auth.
  const signedInAgain = await auth.api.signInEmail({
    body: {email, password: ACTIVE_PASSWORD},
    asResponse: true,
  });
  const newToken = signedInAgain.headers.get('set-auth-token');
  assert.ok(newToken);
  assert.equal(
    (
      await call('GET', '/v1/partner/mobile/session', {
        headers: partnerHeaders(newToken),
      })
    ).status,
    200,
  );
});

test('status lookup requires current consent and an approved partner organization', async () => {
  const partnerId = partnerIds['Eastside Workforce Center'];
  const {token} = await activatePartnerAccount(partnerId, 'east.consent');

  const noConsent = await call('GET', '/v1/partner/mobile/submissions', {
    headers: partnerHeaders(token),
    query: {caseId: 'C-7102'},
  });
  assert.equal(noConsent.status, 403);
  assert.equal(noConsent.body.code, 'CONSENT_REQUIRED');

  await grantConsent(q, 'C-7102', ['Eastside Workforce Center']);
  const withoutCase = await call('GET', '/v1/partner/mobile/submissions', {
    headers: partnerHeaders(token),
    query: {},
  });
  assert.equal(withoutCase.status, 422);
  assert.match(withoutCase.body.error, /case number/i);

  await q("update partners set status = 'suspended' where id = $1", [
    partnerId,
  ]);
  const suspended = await call('GET', '/v1/partner/mobile/submissions', {
    headers: partnerHeaders(token),
    query: {caseId: 'C-7102'},
  });
  assert.equal(suspended.status, 403);
  assert.equal(suspended.body.code, 'PARTNER_SUSPENDED');
});

test('OpenAPI describes Better Auth partner mobile session, status lookup, and admin accounts', async () => {
  const response = await call('GET', '/openapi.json');
  assert.equal(response.status, 200);
  for (const path of [
    '/v1/partner/mobile/session',
    '/v1/partner/mobile/sign-out',
    '/v1/partner/mobile/submissions',
    '/v1/staff/partners/{partnerId}/users',
    '/v1/staff/partners/{partnerId}/users/{username}/status',
  ]) {
    assert.ok(response.body.paths[path], `OpenAPI spec missing ${path}`);
  }
  assert.equal(response.body.paths['/v1/partner/mobile/sign-in'], undefined);
  assert.equal(response.body.paths['/v1/partner/mobile/password'], undefined);
  assert.equal(
    response.body.components.securitySchemes.partnerMobileSession.scheme,
    'bearer',
  );
});

const typedHours = {
  clientCaseId: 'C-7200',
  program: 'snap',
  activityTypeCode: 'WEX',
  hoursCertified: 32,
  activityStartDate: '2026-12-01',
  activityEndDate: '2026-12-31',
  certifyingOfficialTitle: 'Site manager',
};

test('a partner account sends a typed report into the staff queue, under its own name and with no signature', async () => {
  const partnerId = partnerIds[TYPING];
  const {token} = await activatePartnerAccount(partnerId, 'harbor.typed');
  const headers = partnerHeaders(token);
  const send = (kind, record) =>
    call('POST', '/v1/partner/reports', {headers, body: {kind, record}});

  const choices = await call('GET', '/v1/partner/report-choices', {headers});
  assert.equal(choices.status, 200, JSON.stringify(choices.body));
  assert.deepEqual(
    choices.body.programs.snap.activities.map(({code}) => code).sort(),
    ['OJT', 'WEX', 'WKF'],
  );
  assert.deepEqual(
    choices.body.programs.medicaid.activities.map(({code}) => code),
    ['work'],
  );

  const noConsent = await send('activity', typedHours);
  assert.equal(noConsent.status, 403);
  assert.equal(noConsent.body.code, 'CONSENT_REQUIRED');

  await grantConsent(q, 'C-7200', [TYPING]);
  const sent = await send('activity', {
    ...typedHours,
    certifyingOfficialName: 'Someone Else',
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.equal(sent.body.status, 'pending_review');

  const [row] = await q(
    `select s.partner_key_id, s.signature, s.hours::float as hours, s.body->>'certifyingOfficialName' as name, u.username
     from submissions s join partner_users u on u.id = s.partner_user_id where s.case_id = 'C-7200'`,
  );
  assert.deepEqual(row, {
    partner_key_id: null,
    signature: null,
    hours: 32,
    name: 'harbor.typed User',
    username: 'harbor.typed',
  });
  const [entry] = await q(
    "select actor from audit_log where action = 'ACTIVITY_REPORTED' and detail->>'caseId' = 'C-7200'",
  );
  assert.equal(entry.actor, `partner-user:${partnerId}:harbor.typed`);

  const queue = await call('GET', '/v1/staff/queue', {headers: admin.headers});
  const waiting = queue.body.items.find(
    ({clientCaseId}) => clientCaseId === 'C-7200',
  );
  assert.equal(waiting.typedBy, 'harbor.typed User');
  assert.equal(waiting.status, 'pending');

  const listed = await call('GET', '/v1/partner/reports', {headers});
  const mine = listed.body.reports.find(({id}) => id === sent.body.id);
  assert.equal(mine.typedBy, 'harbor.typed User');
  assert.equal(mine.hours, 32);

  assert.equal((await send('activity', typedHours)).status, 409);
});

test('a typed report is refused for the same reasons as a signed one', async () => {
  const partnerId = partnerIds[TYPING];
  const {token} = await activatePartnerAccount(partnerId, 'harbor.refused');
  const headers = partnerHeaders(token);
  const send = (kind, record) =>
    call('POST', '/v1/partner/reports', {headers, body: {kind, record}});
  await grantConsent(q, 'C-7201', [TYPING]);
  const record = {...typedHours, clientCaseId: 'C-7201'};

  assert.equal(
    (
      await call('POST', '/v1/partner/reports', {
        body: {kind: 'activity', record},
      })
    ).status,
    401,
  );
  for (const kind of ['constructor', 'hours', undefined])
    assert.equal((await send(kind, record)).status, 422);
  assert.equal(
    (await send('activity', {...record, activityTypeCode: 'EDU'})).body.code,
    'PARTNER_TYPE_NOT_ALLOWED',
  );
  assert.equal(
    (await send('activity', {...record, supportingEvidence: 'SSN 123-45-6789'}))
      .body.code,
    'SOCIAL_SECURITY_NUMBER',
  );
  assert.equal(
    (await send('activity', {...record, activityEndDate: '2027-01-02'})).status,
    422,
  );

  await q("update partners set status = 'suspended' where id = $1", [
    partnerId,
  ]);
  try {
    assert.equal(
      (await send('activity', record)).body.code,
      'PARTNER_SUSPENDED',
    );
    assert.equal(
      (await call('GET', '/v1/partner/reports', {headers})).status,
      403,
    );
  } finally {
    await q("update partners set status = 'approved' where id = $1", [
      partnerId,
    ]);
  }
  assert.equal(
    (await q("select 1 from submissions where case_id = 'C-7201'")).length,
    0,
  );
});

test('the running service knows a partner account by its browser cookie', async () => {
  await activatePartnerAccount(partnerIds[TYPING], 'harbor.cookie');
  const server = createApp({
    query: wholeDatabase,
    env: {
      ...env,
      betterAuth: undefined,
      BETTER_AUTH_SECRET: crypto.randomBytes(32).toString('hex'),
    },
    serveStatic: false,
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const origin = env.PUBLIC_ORIGIN;
  try {
    const signedIn = await fetch(`${base}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: {origin, 'content-type': 'application/json'},
      body: JSON.stringify({
        email: 'harbor.cookie@partner.example.org',
        password: ACTIVE_PASSWORD,
      }),
    });
    assert.equal(signedIn.status, 200, await signedIn.text());
    const cookie = signedIn.headers
      .getSetCookie()
      .map(line => line.split(';')[0])
      .join('; ');
    const choices = await fetch(`${base}/v1/partner/report-choices`, {
      headers: {cookie},
    });
    assert.equal(choices.status, 200, await choices.text());
    const nobody = await fetch(`${base}/v1/partner/report-choices`);
    assert.equal(nobody.status, 401);
  } finally {
    server.close();
  }
});
