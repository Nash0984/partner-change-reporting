import {test, before} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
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
let auth;
let env;
let admin;
let nextIp = 1;
let partnerIds;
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
});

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
