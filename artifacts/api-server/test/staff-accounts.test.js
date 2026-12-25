// Staff accounts: email invitations, session limits, roles, program access, and password helper checks.
import {test, before} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {handle} from '../src/partner-reporting/routes.js';
import {DEMO_PARTNERS} from '../src/partner-reporting/store.js';
import {signerFor, partnerCall, grantConsent} from './partner-request.js';
import crypto from 'node:crypto';
import {
  passwordProblems,
  hashPassword,
  checkPassword,
  isBreached,
  setBreachRangeLookup,
} from '../src/partner-reporting/staff-accounts.js';
import {
  DEFAULT_TEST_AGENCY,
  provisionAgencyAdmin,
  provisionTestAgency,
  signInStaffForTest,
} from './agency-fixture.js';

// No network in tests. The fake list holds one breached password, in the Pwned Passwords range format.
const BREACHED = 'autumn breeze silver morning';
const breachedSha1 = crypto
  .createHash('sha1')
  .update(BREACHED)
  .digest('hex')
  .toUpperCase();
let listReachable = true;
setBreachRangeLookup(async prefix => {
  if (!listReachable) throw new Error('offline');
  return prefix === breachedSha1.slice(0, 5)
    ? `${breachedSha1.slice(5)}:12\r\nABCDEF0123456789ABCDEF0123456789ABC:0`
    : 'ABCDEF0123456789ABCDEF0123456789ABC:0';
});

const env = {
  PUBLIC_ORIGIN: 'http://test',
  AGENCY_KEY: DEFAULT_TEST_AGENCY.agencyKey,
};
const OWNER_PASSWORD = 'river lantern copper meadow';
let q;
const call = (method, path, body = null, headers = {}, ip = '198.51.100.1') =>
  handle({method, path, body, headers, ip, agencyKey: env.AGENCY_KEY}, q, env);
let owner;

// Invites an account by email and opens a test session for it.
async function newStaff(username, role, programs) {
  const made = await call(
    'POST',
    '/v1/staff/users',
    {
      username,
      displayName: username,
      email: `${username}@example.gov`,
      role,
      programs,
    },
    owner,
  );
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.temporaryPassword, undefined);
  assert.equal(made.body.user.email, `${username}@example.gov`);
  return (
    await signInStaffForTest(q, {
      agencyKey: env.AGENCY_KEY,
      username,
    })
  ).headers;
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
  await grantConsent(q, 'C-7000');
  await provisionAgencyAdmin(rawQ, {
    agencyKey: env.AGENCY_KEY,
    username: 'owner',
    displayName: 'Agency Owner',
    email: 'owner@example.gov',
    password: OWNER_PASSWORD,
  });
  owner = (
    await signInStaffForTest(q, {
      agencyKey: env.AGENCY_KEY,
      username: 'owner',
    })
  ).headers;
});

test('password rules follow NIST SP 800-63B-4: length and context, no composition rules', () => {
  assert.deepEqual(
    passwordProblems('correct horse battery'),
    [],
    'lowercase words with spaces are fine',
  );
  assert.ok(
    passwordProblems('Sh0rt!1').length,
    'under 8 characters fails even with symbols',
  );
  assert.deepEqual(
    passwordProblems('river pond'),
    [],
    'a short passphrase of 8 or more characters passes',
  );
  assert.ok(
    passwordProblems('maria lopez blue garden', {
      username: 'mlopez',
      displayName: 'Maria Lopez',
    }).length,
  );
  assert.ok(passwordProblems('aaaaaaaaaaaaaaaaaaaa').length);
  assert.ok(passwordProblems('abcdefghijk river lantern').length);
  assert.ok(passwordProblems('x'.repeat(201)).length);
  assert.ok(passwordProblems('qwertyuiop garden').length, 'keyboard row');
  assert.ok(
    passwordProblems('bluebird bluebird bluebird').length,
    'one chunk repeated',
  );
  assert.deepEqual(
    passwordProblems('ｒｉｖｅｒ ｌａｎｔｅｒｎ ｃｏｐｐｅｒ'),
    [],
    'full-width text is normalized and counted',
  );
});

test('passwords are stored with scrypt N=2^17 and checked after NFKC normalization', async () => {
  const stored = await hashPassword('ｒｉｖｅｒ ｌａｎｔｅｒｎ ｃｏｐｐｅｒ');
  assert.match(stored, /^scrypt\$131072\$8\$1\$/);
  assert.ok(await checkPassword('river lantern copper', stored));
  assert.ok(!(await checkPassword('river lantern copped', stored)));
});

test('the breached-password list is read by SHA-1 prefix and padded entries are ignored', async () => {
  assert.equal(await isBreached(BREACHED), true);
  assert.equal(await isBreached('river lantern copper meadow'), false);
  listReachable = false;
  assert.equal(await isBreached(BREACHED), null);
  listReachable = true;
});

test('legacy owner-setup, staff sign-in, and staff password routes are removed', async () => {
  assert.equal(
    (
      await call(
        'POST',
        '/v1/staff/owner-setup',
        {username: 'owner2', displayName: 'Owner', password: OWNER_PASSWORD},
        owner,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await call(
        'POST',
        '/v1/staff/sign-in',
        {username: 'owner', password: OWNER_PASSWORD},
        owner,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await call(
        'POST',
        '/v1/staff/password',
        {
          currentPassword: OWNER_PASSWORD,
          newPassword: 'harbor meadow copper lantern',
        },
        owner,
      )
    ).status,
    404,
  );
});

test('the old shared staff token no longer opens anything', async () => {
  assert.equal(
    (
      await call('GET', '/v1/staff/queue', null, {
        'x-staff-token': 'test-staff-token',
      })
    ).status,
    401,
  );
  assert.equal((await call('GET', '/v1/demo/credentials')).status, 404);
});

test('creating a staff account requires a valid unique email and returns no temporary password', async () => {
  const missingEmail = await call(
    'POST',
    '/v1/staff/users',
    {
      username: 'no.email',
      displayName: 'No Email',
      role: 'caseworker',
      programs: ['snap'],
    },
    owner,
  );
  assert.equal(missingEmail.status, 422);

  const made = await call(
    'POST',
    '/v1/staff/users',
    {
      username: 'jkim',
      displayName: 'J. Kim',
      email: 'j.kim@example.gov',
      role: 'caseworker',
      programs: ['snap'],
    },
    owner,
  );
  assert.equal(made.status, 201);
  assert.equal(made.body.temporaryPassword, undefined);
  assert.equal(made.body.user.email, 'j.kim@example.gov');

  const duplicateEmail = await call(
    'POST',
    '/v1/staff/users',
    {
      username: 'jkim2',
      displayName: 'J. Kim Two',
      email: 'J.KIM@EXAMPLE.GOV',
      role: 'caseworker',
      programs: ['snap'],
    },
    owner,
  );
  assert.equal(duplicateEmail.status, 409);
});

test('turning an account off ends its sessions; re-enabling does not issue a temporary password', async () => {
  const cookie = await newStaff('leaving', 'caseworker', ['snap']);
  assert.equal(
    (
      await call(
        'POST',
        '/v1/staff/users/leaving/status',
        {active: false},
        owner,
      )
    ).status,
    200,
  );
  assert.equal(
    (await call('GET', '/v1/staff/session', null, cookie)).status,
    401,
  );
  const back = await call(
    'POST',
    '/v1/staff/users/leaving/status',
    {active: true},
    owner,
  );
  assert.equal(back.status, 200);
  assert.equal(back.body.temporaryPassword, undefined);
  assert.equal(back.body.user.status, 'active');

  assert.equal(
    (await call('POST', '/v1/staff/users/owner/status', {active: false}, owner))
      .status,
    409,
  );
});

test('another admin cannot toggle the owner or an already-active account', async () => {
  const admin = await newStaff('second.admin', 'admin', ['snap']);
  const onOwner = await call(
    'POST',
    '/v1/staff/users/owner/status',
    {active: true},
    admin,
  );
  assert.equal(onOwner.status, 409);
  assert.equal(onOwner.body.temporaryPassword, undefined);
  await newStaff('peer', 'caseworker', ['snap']);
  const onActive = await call(
    'POST',
    '/v1/staff/users/peer/status',
    {active: true},
    admin,
  );
  assert.equal(onActive.status, 409);
  assert.equal(onActive.body.temporaryPassword, undefined);
});

test('sessions end after 1 hour idle and after 24 hours', async () => {
  const idle = (
    await signInStaffForTest(q, {
      agencyKey: env.AGENCY_KEY,
      username: 'owner',
    })
  ).headers;
  await q(
    "update staff_sessions set last_seen_at = now() - interval '61 minutes' where user_id = (select id from staff_users where username = 'owner')",
  );
  assert.equal(
    (await call('GET', '/v1/staff/session', null, idle)).status,
    401,
  );
  const old = (
    await signInStaffForTest(q, {
      agencyKey: env.AGENCY_KEY,
      username: 'owner',
    })
  ).headers;
  await q("update staff_sessions set created_at = now() - interval '25 hours'");
  assert.equal((await call('GET', '/v1/staff/session', null, old)).status, 401);
  owner = (
    await signInStaffForTest(q, {
      agencyKey: env.AGENCY_KEY,
      username: 'owner',
    })
  ).headers;
});

test('caseworkers see and decide only their own programs, and cannot manage accounts', async () => {
  const eastside = signerFor(
    DEMO_PARTNERS.find(p => p.name.startsWith('Eastside')).privateKey,
  );
  const report = o => ({
    clientCaseId: 'C-7000',
    activityTypeCode: 'work',
    hoursCertified: 20,
    activityStartDate: '2026-11-01',
    activityEndDate: '2026-11-30',
    certifyingOfficialName: 'A',
    certifyingOfficialTitle: 'B',
    ...o,
  });
  const medicaid = await partnerCall(
    q,
    env,
    eastside,
    'POST',
    '/v1/activity-certifications',
    report({program: 'medicaid'}),
  );
  const snap = await partnerCall(
    q,
    env,
    eastside,
    'POST',
    '/v1/activity-certifications',
    report({activityTypeCode: 'WEX'}),
  );
  const snapOnly = await newStaff('snap.reviewer', 'caseworker', ['snap']);
  const ids = (
    await call('GET', '/v1/staff/queue', null, snapOnly)
  ).body.items.map(i => i.id);
  assert.ok(ids.includes(snap.body.id) && !ids.includes(medicaid.body.id));
  assert.equal(
    (
      await call(
        'POST',
        `/v1/staff/submissions/${medicaid.body.id}/decision`,
        {decision: 'approve'},
        snapOnly,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await call(
        'POST',
        `/v1/staff/submissions/${snap.body.id}/decision`,
        {decision: 'approve'},
        snapOnly,
      )
    ).status,
    200,
  );
  assert.equal(
    (await call('GET', '/v1/staff/users', null, snapOnly)).status,
    403,
  );
  assert.equal(
    (await call('GET', '/v1/staff/audit', null, snapOnly)).status,
    403,
  );
  const actor = await q(
    "select actor from audit_log where action = 'REPORT_APPROVED' and detail->>'id' = $1",
    [snap.body.id],
  );
  assert.equal(
    actor[0].actor,
    'staff:snap.reviewer',
    'the audit log names the real person',
  );
  const medicaidOnly = await newStaff('mcd.reviewer', 'caseworker', [
    'medicaid',
  ]);
  assert.equal(
    (await call('GET', '/v1/staff/ledger/C-1001', null, medicaidOnly)).status,
    403,
  );
  assert.equal(
    (
      await call(
        'POST',
        '/v1/staff/users/mcd.reviewer/program-access',
        {programs: ['medicaid', 'snap']},
        owner,
      )
    ).status,
    200,
  );
  assert.equal(
    (await call('GET', '/v1/staff/ledger/C-1001', null, medicaidOnly)).status,
    200,
  );
});

test('only well-formed session cookies are logged as refused, at most 100 a minute per address', async () => {
  const count = async () =>
    (
      await q(
        "select count(*)::int as n from audit_log where action = 'STAFF_ACCESS_REFUSED'",
      )
    )[0].n;
  const start = await count();
  await call(
    'GET',
    '/v1/staff/queue',
    null,
    {cookie: 'staff_session=short'},
    '192.0.2.99',
  );
  assert.equal(await count(), start, 'a malformed cookie is not logged');
  for (let i = 0; i < 105; i++)
    await call(
      'GET',
      '/v1/staff/queue',
      null,
      {cookie: 'staff_session=' + 'a'.repeat(43)},
      '192.0.2.99',
    );
  assert.equal(await count(), start + 100);
});
