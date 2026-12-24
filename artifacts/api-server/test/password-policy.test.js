// The owner-set minimum password length: default, floor, ceiling, owner-only edits, audit entries and the
// rule that a change reaches only new or changed passwords.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import crypto from 'node:crypto';
import {after, before, test} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {createApp} from '../src/app.ts';
import {createPgliteQuery} from './pglite-query.js';
import {migrateSchema} from '../src/partner-reporting/schema-migrations.js';
import {
  clampMinimumLength,
  DEFAULT_PASSWORD_MINIMUM_LENGTH,
  getPasswordMinimumLength,
  isPlatformOwner,
  PASSWORD_LENGTH_CEILING,
  PASSWORD_LENGTH_FLOOR,
  PASSWORD_POLICY_ACTION,
} from '../src/partner-reporting/password-policy.js';
import {passwordProblems} from '../src/partner-reporting/staff-accounts.js';
import {
  enrollSecondFactor,
  signInWithAuthenticator,
} from './second-factor-fixture.js';

const OWNER_SETUP_CODE = 'test-only-owner-setup-code';
const env = {
  SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
  OWNER_SETUP_CODE,
};
const ORIGIN = {Origin: 'http://127.0.0.1:8080'};
const OWNER_EMAIL = 'owner@example.gov';
const OWNER_PASSWORD = 'lantern8'; // exactly 8 characters, valid under the default
let db;
let query;
let server;
let baseUrl;
let ownerCookie;

async function request(
  path,
  {method = 'GET', body, cookie, headers: extraHeaders} = {},
) {
  const headers = {...ORIGIN};
  Object.assign(headers, extraHeaders);
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

const signUp = (email, password, name = 'Staff Person') =>
  request('/api/auth/sign-up/email', {
    method: 'POST',
    body: {name, email, password},
    headers: {'x-owner-setup-code': OWNER_SETUP_CODE},
  });
const signIn = (email, password) =>
  request('/api/auth/sign-in/email', {
    method: 'POST',
    body: {email, password},
  });
const putPolicy = (cookie, body) =>
  request('/v1/platform-health/password-policy', {
    method: 'PUT',
    cookie,
    body,
  });
const cookieOf = res => res.headers.get('set-cookie').split(';')[0];
const post = (path, {cookie, body}) =>
  request(path, {method: 'POST', cookie, body});
// Staff routes refuse a session that has not passed a second factor, so each person here enrolls an authenticator.
const authenticators = new Map();
async function withSecondFactor(email, password, signUpResponse) {
  const enrolled = await enrollSecondFactor(post, {
    cookie: cookieOf(signUpResponse),
    password,
  });
  authenticators.set(email, enrolled.secret);
  return enrolled.cookie;
}

// A staff row for an invited person; signing up with the same email links the Better Auth user to it.
async function invite(email, username, role, isOwner = false) {
  await query(
    `insert into staff_users
       (username, display_name, email, role, password_hash, is_owner, must_change_password)
     values ($1, $1, $2, $3, 'better-auth-managed', $4, false)`,
    [username, email, role, isOwner],
  );
}

async function auditEntries() {
  return query(
    'select actor, detail from audit_log where action = $1 order by id',
    [PASSWORD_POLICY_ACTION],
  );
}

before(async () => {
  db = new PGlite();
  query = createPgliteQuery(db);
  await migrateSchema(query);
  const app = createApp({query, env, serveStatic: false});
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server)
    await new Promise((resolve, reject) =>
      server.close(error => (error ? reject(error) : resolve())),
    );
  if (db) await db.close();
});

test('the minimum defaults to 8 and the public route shows it without a sign-in', async () => {
  assert.equal(DEFAULT_PASSWORD_MINIMUM_LENGTH, 8);
  const rows = await query(
    'select password_minimum_length from platform_health_settings where id = 1',
  );
  assert.equal(rows[0].password_minimum_length, 8);

  const res = await request('/v1/platform-health/password-policy');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    success: true,
    passwordPolicy: {minimumLength: 8, floor: 6, ceiling: 64, default: 8},
  });
});

test('under the default, 7 characters are refused and 8 are accepted for the first owner', async () => {
  const tooShort = await signUp(OWNER_EMAIL, 'seven77', 'Platform Owner');
  assert.equal(tooShort.status, 400);
  assert.equal((await tooShort.json()).code, 'PASSWORD_TOO_SHORT');
  assert.equal((await query('select 1 from staff_users')).length, 0);

  const ok = await signUp(OWNER_EMAIL, OWNER_PASSWORD, 'Platform Owner');
  assert.equal(ok.status, 200, await ok.clone().text());
  ownerCookie = await withSecondFactor(OWNER_EMAIL, OWNER_PASSWORD, ok);
  const owner = await query('select is_owner, agency_key from staff_users');
  assert.equal(owner[0].is_owner, true);
});

test('only the platform owner can change the minimum', async () => {
  // A platform administrator and a platform operator who are not the owner.
  await invite('admin@example.gov', 'second-admin', 'platform_admin');
  await invite('operator@example.gov', 'an-operator', 'platform_operator');
  const adminUp = await signUp(
    'admin@example.gov',
    'harbor meadow',
    'Second Admin',
  );
  const operatorUp = await signUp(
    'operator@example.gov',
    'harbor meadow',
    'An Operator',
  );
  assert.equal(adminUp.status, 200, await adminUp.clone().text());
  assert.equal(operatorUp.status, 200);

  const adminCookie = await withSecondFactor(
    'admin@example.gov',
    'harbor meadow',
    adminUp,
  );
  const operatorCookie = await withSecondFactor(
    'operator@example.gov',
    'harbor meadow',
    operatorUp,
  );
  for (const cookie of [adminCookie, operatorCookie]) {
    const denied = await putPolicy(cookie, {minimumLength: 10});
    assert.equal(denied.status, 403);
  }
  const anonymous = await putPolicy(undefined, {minimumLength: 10});
  assert.equal(anonymous.status, 401);
  assert.equal(await getPasswordMinimumLength(query), 8);
  assert.deepEqual(await auditEntries(), []);

  assert.equal(isPlatformOwner({is_owner: true, agency_key: null}), true);
  assert.equal(isPlatformOwner({is_owner: true, agency_key: 'phila'}), false);
  assert.equal(isPlatformOwner({is_owner: false, agency_key: null}), false);
  assert.equal(isPlatformOwner(null), false);
});

test('the server holds the minimum between the floor of 6 and the ceiling of 64', async () => {
  assert.equal(PASSWORD_LENGTH_FLOOR, 6);
  assert.equal(PASSWORD_LENGTH_CEILING, 64);
  for (const bad of [5, 0, -1, 65, 100, 8.5, '8', null, true, [8], {}]) {
    const res = await putPolicy(ownerCookie, {minimumLength: bad});
    assert.equal(res.status, 422, `minimumLength ${JSON.stringify(bad)}`);
  }
  assert.equal(
    (await putPolicy(ownerCookie, {minimumLength: 8, extra: 1})).status,
    422,
  );
  assert.equal((await putPolicy(ownerCookie, {})).status, 422);
  assert.equal(await getPasswordMinimumLength(query), 8);

  // The database refuses a value outside the range even if the route were bypassed.
  await assert.rejects(
    query(
      'update platform_health_settings set password_minimum_length = 5 where id = 1',
    ),
  );
  await assert.rejects(
    query(
      'update platform_health_settings set password_minimum_length = 65 where id = 1',
    ),
  );

  for (const edge of [6, 64]) {
    const res = await putPolicy(ownerCookie, {minimumLength: edge});
    assert.equal(res.status, 200, `edge ${edge}`);
    assert.equal((await res.json()).passwordPolicy.minimumLength, edge);
  }
});

test('at the floor of 6 a 6 character password is accepted and 5 is refused; at the ceiling of 64 shorter ones are refused', async () => {
  assert.equal((await putPolicy(ownerCookie, {minimumLength: 6})).status, 200);
  await invite('floor@example.gov', 'floor-user', 'caseworker');
  assert.equal((await signUp('floor@example.gov', 'five5')).status, 400);
  assert.equal((await signUp('floor@example.gov', 'sixsix')).status, 200);

  assert.equal((await putPolicy(ownerCookie, {minimumLength: 64})).status, 200);
  await invite('ceiling@example.gov', 'ceiling-user', 'caseworker');
  assert.equal(
    (await signUp('ceiling@example.gov', 'x'.repeat(63))).status,
    400,
  );
  assert.equal(
    (await signUp('ceiling@example.gov', 'x'.repeat(64))).status,
    200,
  );
});

test('a change applies to new and changed passwords only and never locks out an existing account', async () => {
  assert.equal((await putPolicy(ownerCookie, {minimumLength: 12})).status, 200);

  // The owner's 8 character password still signs in.
  const cookie = await signInWithAuthenticator(post, {
    email: OWNER_EMAIL,
    password: OWNER_PASSWORD,
    secret: authenticators.get(OWNER_EMAIL),
  });

  // A new sign-up under 12 is refused, 12 is accepted.
  await invite('new@example.gov', 'new-user', 'caseworker');
  assert.equal((await signUp('new@example.gov', 'eleven-char')).status, 400);
  assert.equal((await signUp('new@example.gov', 'twelve-chars')).status, 200);

  // A password change must meet the live minimum too.
  const short = await request('/api/auth/change-password', {
    method: 'POST',
    cookie,
    body: {currentPassword: OWNER_PASSWORD, newPassword: 'tenchars10'},
  });
  assert.equal(short.status, 400);
  assert.equal((await short.json()).code, 'PASSWORD_TOO_SHORT');
  const long = await request('/api/auth/change-password', {
    method: 'POST',
    cookie,
    body: {currentPassword: OWNER_PASSWORD, newPassword: 'twelve chars'},
  });
  assert.equal(long.status, 200, await long.clone().text());
  assert.equal((await signIn(OWNER_EMAIL, 'twelve chars')).status, 200);
});

test('lowering the minimum takes effect on the next password without a restart', async () => {
  assert.equal((await putPolicy(ownerCookie, {minimumLength: 7})).status, 200);
  await invite('lower@example.gov', 'lower-user', 'caseworker');
  assert.equal((await signUp('lower@example.gov', 'six666')).status, 400);
  assert.equal((await signUp('lower@example.gov', 'seven77')).status, 200);
});

test('each change is audit-logged with the old value, the new value and who changed it; a repeat is not logged', async () => {
  const before = (await auditEntries()).length;
  assert.equal((await putPolicy(ownerCookie, {minimumLength: 9})).status, 200);
  assert.equal((await putPolicy(ownerCookie, {minimumLength: 9})).status, 200);
  const entries = await auditEntries();
  assert.equal(entries.length, before + 1);
  const owner = (
    await query('select id, username from staff_users where is_owner')
  )[0];
  const last = entries.at(-1);
  assert.equal(last.actor, `platform-user:${owner.id}`);
  assert.deepEqual(last.detail, {
    oldValue: 7,
    newValue: 9,
    changedByUserId: owner.id,
    changedByUsername: owner.username,
  });
  // The first entry replaced the default of 8.
  assert.equal(entries[0].detail.oldValue, 8);
  assert.equal(entries[0].detail.newValue, 6);
  const setting = await query(
    `select password_minimum_length_updated_by as by, password_minimum_length_updated_at as at
     from platform_health_settings where id = 1`,
  );
  assert.equal(setting[0].by, `platform-user:${owner.id}`);
  assert.ok(setting[0].at);
});

test('passwordProblems uses the live minimum and never goes below the floor of 6', () => {
  const ok = 'harbor meadow';
  assert.equal(passwordProblems('abcde7').length, 1, 'default minimum is 8');
  assert.deepEqual(passwordProblems(ok, {minimumLength: 12}), []);
  assert.equal(passwordProblems('harbor mead', {minimumLength: 12}).length, 1);
  assert.match(
    passwordProblems('harbor mead', {minimumLength: 12})[0],
    /at least 12 characters/,
  );
  // A bad or low value is held at the floor, not below it.
  for (const low of [0, 1, 5, -3, 'x', null, NaN]) {
    const problems = passwordProblems('mango', {minimumLength: low});
    assert.equal(
      problems.length,
      1,
      `5 characters with minimum ${String(low)}`,
    );
  }
  assert.deepEqual(passwordProblems('mangos', {minimumLength: 6}), []);
  // A value above the ceiling is held at 64.
  assert.equal(clampMinimumLength(500), 64);
  assert.equal(clampMinimumLength(2), 6);
  assert.equal(clampMinimumLength('abc'), 8);
});

test('a database without migration 0025 reads as the default 8; other database errors are not hidden', async () => {
  const notMigrated = async () => {
    throw Object.assign(new Error('column does not exist'), {code: '42703'});
  };
  assert.equal(await getPasswordMinimumLength(notMigrated), 8);
  const broken = async () => {
    throw Object.assign(new Error('connection lost'), {code: '08006'});
  };
  await assert.rejects(getPasswordMinimumLength(broken), /connection lost/);
});
