// Staff sign-in requires a second factor, enforced on the server. A session reached by password or by an email
// link alone is refused on every staff and platform route; a passkey sign-in (user verification required), a
// verified authenticator code and a backup code each satisfy it; the platform owner can reset another person's
// second factor, and each reset is audit-logged.
import {after, before, test} from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {migrateSchema} from '../src/partner-reporting/schema-migrations.js';
import {
  createStaffAuth,
  resolveBetterAuthSession,
} from '../src/partner-reporting/better-auth.js';
import {handle} from '../src/partner-reporting/routes.js';
import {createPgliteQuery} from './pglite-query.js';
import {
  cookieHeaderFrom,
  secretFromUri,
  totpCode,
} from './second-factor-fixture.js';
import {createVirtualPasskey} from './virtual-passkey.js';

const ORIGIN = 'http://127.0.0.1:8080';
const RP_ID = '127.0.0.1';
const OWNER = {
  email: 'owner@example.gov',
  name: 'Olive Owner',
  password: 'river lantern copper meadow',
};
const OPERATOR = {
  email: 'operator@example.gov',
  name: 'Omar Operator',
  password: 'harbor meadow copper lantern',
};
const SECOND_ADMIN = {
  email: 'second.admin@example.gov',
  name: 'Sam Second',
  password: 'cedar orchard lantern river',
};
const OWNER_SETUP_CODE = 'test-only-owner-setup-code';

let db;
let q;
let auth;
const magicLinks = [];

before(async () => {
  db = new PGlite();
  q = createPgliteQuery(db);
  await migrateSchema(q);
  auth = createStaffAuth({
    pool: q.pool,
    query: q,
    env: {
      NODE_ENV: 'test',
      SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
      OWNER_SETUP_CODE,
    },
    sendMagicLink: async link => {
      magicLinks.push(link);
    },
  });
});

after(async () => {
  await db.close();
});

// A request to Better Auth's own routes, as the browser sends it.
function authFetch(
  path,
  {method = 'GET', cookie, body, headers: extraHeaders} = {},
) {
  const headers = {Origin: ORIGIN};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  for (const [name, value] of Object.entries(extraHeaders || {}))
    headers[name] = value;
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}
const post = (path, {cookie, body, headers}) =>
  authFetch(path, {method: 'POST', cookie, body, headers});
const cookieOf = response => cookieHeaderFrom(response);

// A request to the staff API, resolved the way the server resolves a browser session.
async function staff(cookie, method, path, body = null) {
  const {user, session} = cookie
    ? await resolveBetterAuthSession(auth, {cookie})
    : {user: null, session: null};
  return handle(
    {
      method,
      path,
      query: {},
      headers: cookie ? {cookie} : {},
      body,
      rawBody: Buffer.alloc(0),
      ip: '203.0.113.10',
      agencyKey: null,
      betterAuthUser: user,
      betterAuthSession: session,
      staffAuth: auth,
    },
    q,
    {OWNER_SETUP_CODE},
  );
}

async function signUp({email, name, password}) {
  const response = await post('/sign-up/email', {
    body: {email, name, password},
    headers: {'x-owner-setup-code': OWNER_SETUP_CODE},
  });
  assert.equal(response.status, 200, await response.clone().text());
  return cookieOf(response);
}

// Sign-in by a one-time email link: a single factor, like a password.
// Better Auth deletes the password and the sessions of an account whose email is not marked verified when a magic
// link first proves that mailbox, so these accounts are marked verified first, as they would be after a first link.
async function signInByEmailLink(email) {
  await q('update "user" set "emailVerified" = true where email = $1', [email]);
  magicLinks.length = 0;
  const sent = await post('/sign-in/magic-link', {
    body: {email, callbackURL: '/staff/queue'},
  });
  assert.equal(sent.status, 200, await sent.clone().text());
  const url = new URL(magicLinks.at(-1).url);
  const verified = await authFetch(`/magic-link/verify${url.search}`, {
    method: 'GET',
  });
  assert.ok(verified.status < 400, `link status ${verified.status}`);
  return cookieOf(verified);
}

async function enrollAuthenticator(cookie, password) {
  const enabled = await post('/two-factor/enable', {cookie, body: {password}});
  assert.equal(enabled.status, 200, await enabled.clone().text());
  const {totpURI, backupCodes} = await enabled.json();
  const secret = secretFromUri(totpURI);
  return {secret, backupCodes};
}

async function verifyCode(cookie, secret) {
  return post('/two-factor/verify-totp', {
    cookie,
    body: {code: totpCode(secret)},
  });
}

async function sessionState(cookie) {
  const response = await staff(cookie, 'GET', '/v1/staff/session');
  assert.equal(response.status, 200);
  return response.body.secondFactor;
}

const factors = {};

test('first-owner sign-up still works on an empty database and leaves the owner at enrollment', async () => {
  const before = await staff(null, 'GET', '/v1/staff/owner-setup/status');
  assert.deepEqual(before.body, {
    success: true,
    ownerExists: false,
    setupCodeRequired: true,
  });

  const rejected = await post('/sign-up/email', {
    body: {
      email: 'attacker@example.gov',
      name: 'Unauthorized Owner',
      password: 'long enough test password',
    },
  });
  assert.equal(rejected.status, 403);
  assert.match((await rejected.json()).message, /setup code/i);

  factors.ownerPasswordSession = await signUp(OWNER);

  const owner = await q(
    'select is_owner, role, agency_key from staff_users where email = $1',
    [OWNER.email],
  );
  assert.equal(owner[0].is_owner, true);
  assert.equal(owner[0].role, 'platform_admin');
  assert.equal(
    (await staff(null, 'GET', '/v1/staff/owner-setup/status')).body.ownerExists,
    true,
  );

  const state = await sessionState(factors.ownerPasswordSession);
  assert.equal(state.required, true);
  assert.equal(state.satisfied, false);
  assert.equal(state.authenticatorEnrolled, false);
  assert.equal(state.passkeys, 0);
});

test('a session reached by password alone is refused on staff and platform routes', async () => {
  const cookie = factors.ownerPasswordSession;
  for (const [method, path] of [
    ['GET', '/v1/staff/users'],
    ['GET', '/v1/staff/queue'],
    ['GET', '/v1/staff/audit'],
    ['GET', '/v1/platform-health/overview'],
    ['GET', '/v1/platform-health/agencies'],
    ['POST', '/v1/staff/users'],
  ]) {
    const refused = await staff(cookie, method, path, {});
    assert.equal(refused.status, 403, `${method} ${path}`);
    assert.equal(refused.body.code, 'SECOND_FACTOR_REQUIRED', path);
  }
  const logged = await q(
    `select detail from audit_log where action = 'ACCESS_REFUSED'
     and detail->>'reason' = 'second factor needed'`,
  );
  assert.ok(logged.length >= 1);
});

test('a password-only session can still read its status', async () => {
  const response = await staff(
    factors.ownerPasswordSession,
    'GET',
    '/v1/staff/session',
  );
  assert.equal(response.status, 200);
  assert.equal(response.body.user.isOwner, true);
  assert.equal(response.body.secondFactor.satisfied, false);
});

test('an unverified authenticator does not satisfy the requirement; a wrong code is refused', async () => {
  const cookie = factors.ownerPasswordSession;
  const wrongPassword = await post('/two-factor/enable', {
    cookie,
    body: {password: 'not the password'},
  });
  assert.equal(wrongPassword.status, 400);

  const enrolled = await enrollAuthenticator(cookie, OWNER.password);
  assert.equal(enrolled.backupCodes.length, 10);
  factors.ownerSecret = enrolled.secret;
  factors.ownerBackupCodes = enrolled.backupCodes;

  // Set up but not yet proven.
  assert.equal((await sessionState(cookie)).satisfied, false);
  const wrong = await post('/two-factor/verify-totp', {
    cookie,
    body: {code: '000000'},
  });
  assert.ok(wrong.status >= 400);
  assert.equal((await sessionState(cookie)).satisfied, false);
  assert.equal((await staff(cookie, 'GET', '/v1/staff/users')).status, 403);
});

test('enrollment then a verified code opens the staff and platform routes', async () => {
  const verified = await verifyCode(
    factors.ownerPasswordSession,
    factors.ownerSecret,
  );
  assert.equal(verified.status, 200, await verified.clone().text());
  factors.ownerSession = cookieOf(verified);

  const state = await sessionState(factors.ownerSession);
  assert.equal(state.satisfied, true);
  assert.equal(state.method, 'totp');
  assert.equal(state.authenticatorEnrolled, true);

  assert.equal(
    (await staff(factors.ownerSession, 'GET', '/v1/staff/users')).status,
    200,
  );
  assert.equal(
    (await staff(factors.ownerSession, 'GET', '/v1/platform-health/overview'))
      .status,
    200,
  );
});

test('a later password sign-in stops at the code prompt and gives no session', async () => {
  const first = await post('/sign-in/email', {
    body: {email: OWNER.email, password: OWNER.password},
  });
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.equal(body.twoFactorRedirect, true);
  const challenge = cookieOf(first);
  assert.ok(!/session_token=/.test(challenge));

  const refused = await post('/two-factor/verify-totp', {
    cookie: challenge,
    body: {code: '123456'},
  });
  assert.equal(refused.status, 401);

  const second = await verifyCode(challenge, factors.ownerSecret);
  assert.equal(second.status, 200, await second.clone().text());
  const cookie = cookieOf(second);
  assert.equal((await sessionState(cookie)).method, 'totp');
  assert.equal((await staff(cookie, 'GET', '/v1/staff/users')).status, 200);
});

test('a backup code signs in once and cannot be used again', async () => {
  const code = factors.ownerBackupCodes[0];
  const signIn = async () => {
    const first = await post('/sign-in/email', {
      body: {email: OWNER.email, password: OWNER.password},
    });
    return cookieOf(first);
  };
  const accepted = await post('/two-factor/verify-backup-code', {
    cookie: await signIn(),
    body: {code},
  });
  assert.equal(accepted.status, 200, await accepted.clone().text());
  const cookie = cookieOf(accepted);
  const state = await sessionState(cookie);
  assert.equal(state.satisfied, true);
  assert.equal(state.method, 'backup_code');
  assert.equal((await staff(cookie, 'GET', '/v1/staff/users')).status, 200);

  const reused = await post('/two-factor/verify-backup-code', {
    cookie: await signIn(),
    body: {code},
  });
  assert.ok(reused.status >= 400);
});

test('an email link alone is refused, and cannot add or change a second factor', async () => {
  const cookie = await signInByEmailLink(OWNER.email);
  const state = await sessionState(cookie);
  assert.equal(state.satisfied, false);
  assert.equal(state.authenticatorEnrolled, true);
  assert.equal((await staff(cookie, 'GET', '/v1/staff/users')).status, 403);
  assert.equal(
    (await staff(cookie, 'GET', '/v1/platform-health/overview')).status,
    403,
  );

  // The person already has an authenticator, so this session may not change second factors.
  for (const path of [
    '/two-factor/disable',
    '/two-factor/generate-backup-codes',
    '/two-factor/get-totp-uri',
  ]) {
    const response = await post(path, {
      cookie,
      body: {password: OWNER.password},
    });
    assert.equal(response.status, 403, path);
    assert.equal((await response.json()).code, 'SECOND_FACTOR_REQUIRED', path);
  }
  const registerOptions = await authFetch(
    '/passkey/generate-register-options',
    {
      cookie,
    },
  );
  assert.equal(registerOptions.status, 403);

  // It can step up with a code from the authenticator, which satisfies the requirement for this session.
  const stepUp = await verifyCode(cookie, factors.ownerSecret);
  assert.equal(stepUp.status, 200, await stepUp.clone().text());
  assert.equal((await sessionState(cookie)).method, 'totp');
  assert.equal((await staff(cookie, 'GET', '/v1/staff/users')).status, 200);
});

test('a session that passed a second factor can make new backup codes, which end the old ones', async () => {
  const unusedOld = factors.ownerBackupCodes[1];
  const made = await post('/two-factor/generate-backup-codes', {
    cookie: factors.ownerSession,
    body: {password: OWNER.password},
  });
  assert.equal(made.status, 200, await made.clone().text());
  const {backupCodes} = await made.json();
  assert.equal(backupCodes.length, 10);
  assert.ok(!backupCodes.includes(unusedOld));

  const signIn = async () =>
    cookieOf(
      await post('/sign-in/email', {
        body: {email: OWNER.email, password: OWNER.password},
      }),
    );
  const oldRefused = await post('/two-factor/verify-backup-code', {
    cookie: await signIn(),
    body: {code: unusedOld},
  });
  assert.ok(oldRefused.status >= 400, 'an old backup code is refused');
  const newAccepted = await post('/two-factor/verify-backup-code', {
    cookie: await signIn(),
    body: {code: backupCodes[0]},
  });
  assert.equal(newAccepted.status, 200, await newAccepted.clone().text());
  assert.equal(
    (await sessionState(cookieOf(newAccepted))).method,
    'backup_code',
  );

  // A wrong password does not make codes.
  const wrong = await post('/two-factor/generate-backup-codes', {
    cookie: factors.ownerSession,
    body: {password: 'not the password'},
  });
  assert.ok(wrong.status >= 400);
});

test('ten wrong codes from an existing session lock code checks, and a right code clears the count', async () => {
  const cookie = await signInByEmailLink(OWNER.email);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const wrong = await post('/two-factor/verify-totp', {
      cookie,
      body: {code: '000000'},
    });
    assert.ok(wrong.status >= 400);
  }
  // Locked: even the right code is refused now.
  const locked = await verifyCode(cookie, factors.ownerSecret);
  assert.equal(locked.status, 429);
  assert.equal((await sessionState(cookie)).satisfied, false);

  // The lock lapses after 15 minutes; a right code then opens the session and clears the count.
  await q(
    `update "twoFactor" set "lockedUntil" = now() - interval '1 minute'
      where "userId" = (select auth_user_id from staff_users where is_owner)`,
  );
  const opened = await verifyCode(cookie, factors.ownerSecret);
  assert.equal(opened.status, 200, await opened.clone().text());
  assert.equal((await sessionState(cookie)).satisfied, true);
  const count = await q(
    `select "failedVerificationCount" as n from "twoFactor"
      where "userId" = (select auth_user_id from staff_users where is_owner)`,
  );
  assert.equal(count[0].n, 0);
});

test('the owner adds staff, who enroll; a passkey sign-in counts as a second factor on its own', async () => {
  for (const [person, role, username] of [
    [OPERATOR, 'platform_operator', 'omar-operator'],
    [SECOND_ADMIN, 'platform_admin', 'sam-second'],
  ]) {
    const created = await staff(
      factors.ownerSession,
      'POST',
      '/v1/staff/users',
      {
        username,
        displayName: person.name,
        email: person.email,
        role,
      },
    );
    assert.equal(created.status, 201, JSON.stringify(created.body));
  }

  // The operator signs up with a password, then registers a passkey. Registering the first second factor is the
  // enrollment, so a session with no second factor yet may do it.
  const passwordSession = await signUp(OPERATOR);
  assert.equal((await sessionState(passwordSession)).satisfied, false);
  assert.equal(
    (await staff(passwordSession, 'GET', '/v1/platform-health/overview'))
      .status,
    403,
  );

  const passkey = createVirtualPasskey({rpId: RP_ID, origin: ORIGIN});
  const registerOptions = await authFetch(
    '/passkey/generate-register-options',
    {
      cookie: passwordSession,
    },
  );
  assert.equal(
    registerOptions.status,
    200,
    await registerOptions.clone().text(),
  );
  const challengeCookie = [passwordSession, cookieOf(registerOptions)].join(
    '; ',
  );

  // A passkey that did not verify the person is refused.
  const unverified = await post('/passkey/verify-registration', {
    cookie: challengeCookie,
    body: {
      response: passkey.register(await registerOptions.clone().json(), {
        userVerified: false,
      }),
    },
  });
  assert.ok(unverified.status >= 400, 'registration without user verification');
  assert.equal((await q('select count(*)::int as n from passkey'))[0].n, 0);

  const options2 = await authFetch('/passkey/generate-register-options', {
    cookie: passwordSession,
  });
  const registered = await post('/passkey/verify-registration', {
    cookie: [passwordSession, cookieOf(options2)].join('; '),
    body: {response: passkey.register(await options2.json())},
  });
  assert.equal(registered.status, 200, await registered.clone().text());
  // Registering a passkey is not itself a second factor check on the session.
  assert.equal((await sessionState(passwordSession)).satisfied, false);

  // Signing in with the passkey, with user verification, satisfies the requirement.
  const authOptions = await authFetch('/passkey/generate-authenticate-options');
  const optionsBody = await authOptions.clone().json();

  const unverifiedSignIn = await post('/passkey/verify-authentication', {
    cookie: cookieOf(authOptions),
    body: {response: passkey.authenticate(optionsBody, {userVerified: false})},
  });
  assert.ok(
    unverifiedSignIn.status >= 400,
    'sign-in without user verification',
  );

  const authOptions2 = await authFetch(
    '/passkey/generate-authenticate-options',
  );
  const signedIn = await post('/passkey/verify-authentication', {
    cookie: cookieOf(authOptions2),
    body: {response: passkey.authenticate(await authOptions2.clone().json())},
  });
  assert.equal(signedIn.status, 200, await signedIn.clone().text());
  const passkeySession = cookieOf(signedIn);
  const state = await sessionState(passkeySession);
  assert.equal(state.satisfied, true);
  assert.equal(state.method, 'passkey');
  assert.equal(state.passkeys, 1);
  assert.equal(
    (await staff(passkeySession, 'GET', '/v1/platform-health/overview')).status,
    200,
  );
  factors.operatorPasskeySession = passkeySession;
  factors.operatorPasswordSession = passwordSession;
});

test('only the platform owner can reset a second factor; an administrator who is not the owner cannot', async () => {
  const secondAdminSession = await signUp(SECOND_ADMIN);
  const enrolled = await enrollAuthenticator(
    secondAdminSession,
    SECOND_ADMIN.password,
  );
  const verified = await verifyCode(secondAdminSession, enrolled.secret);
  assert.equal(verified.status, 200, await verified.clone().text());
  const adminCookie = cookieOf(verified);
  assert.equal(
    (await staff(adminCookie, 'GET', '/v1/staff/users')).status,
    200,
  );

  const denied = await staff(
    adminCookie,
    'POST',
    '/v1/staff/users/omar-operator/second-factor-reset',
    {},
  );
  assert.equal(denied.status, 403);
  assert.match(denied.body.error, /platform owner/i);
  assert.equal((await q('select count(*)::int as n from passkey'))[0].n, 1);

  // A password-only session of the owner cannot reset anyone either.
  const ownerLink = await signInByEmailLink(OWNER.email);
  const refused = await staff(
    ownerLink,
    'POST',
    '/v1/staff/users/omar-operator/second-factor-reset',
    {},
  );
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, 'SECOND_FACTOR_REQUIRED');
});

test('the owner resets another staff member: second factor and sessions are removed and the reset is audited', async () => {
  const before = await staff(factors.ownerSession, 'GET', '/v1/staff/users');
  const listed = before.body.users.find(u => u.username === 'omar-operator');
  assert.deepEqual(listed.secondFactor, {authenticator: false, passkeys: 1});

  const ownerUsername = (
    await q('select username from staff_users where is_owner')
  )[0].username;
  // Not your own: the owner cannot reset themself.
  const ownSelf = await staff(
    factors.ownerSession,
    'POST',
    `/v1/staff/users/${ownerUsername}/second-factor-reset`,
    {},
  );
  assert.equal(ownSelf.status, 409);

  const reset = await staff(
    factors.ownerSession,
    'POST',
    '/v1/staff/users/omar-operator/second-factor-reset',
    {},
  );
  assert.equal(reset.status, 200, JSON.stringify(reset.body));
  assert.equal(reset.body.removed.passkeysRemoved, 1);
  assert.ok(reset.body.removed.sessionsEnded >= 2);

  assert.equal((await q('select count(*)::int as n from passkey'))[0].n, 0);
  const operatorAuthId = (
    await q('select auth_user_id from staff_users where username = $1', [
      'omar-operator',
    ])
  )[0].auth_user_id;
  assert.equal(
    (
      await q('select count(*)::int as n from "session" where "userId" = $1', [
        operatorAuthId,
      ])
    )[0].n,
    0,
  );
  assert.equal(
    (
      await q(
        'select count(*)::int as n from staff_session_assurance where session_id not in (select id from "session")',
      )
    )[0].n,
    0,
  );

  // Their old sessions are gone; signing in again starts at enrollment.
  assert.equal(
    (await staff(factors.operatorPasskeySession, 'GET', '/v1/staff/session'))
      .status,
    401,
  );
  const again = await post('/sign-in/email', {
    body: {email: OPERATOR.email, password: OPERATOR.password},
  });
  const state = await sessionState(cookieOf(again));
  assert.equal(state.satisfied, false);
  assert.equal(state.authenticatorEnrolled, false);
  assert.equal(state.passkeys, 0);

  const entries = await q(
    "select actor, detail from audit_log where action = 'STAFF_SECOND_FACTOR_RESET'",
  );
  assert.equal(entries.length, 1);
  assert.equal(entries[0].actor, `staff:${ownerUsername}`);
  assert.equal(entries[0].detail.username, 'omar-operator');
  assert.equal(entries[0].detail.passkeysRemoved, 1);
});

test('a cookie session from before Better Auth never passes the second factor check', async () => {
  const owner = (await q('select id from staff_users where is_owner'))[0];
  const token = crypto.randomBytes(32).toString('base64url');
  await q('insert into staff_sessions (token_hash, user_id) values ($1, $2)', [
    crypto.createHash('sha256').update(token).digest('hex'),
    owner.id,
  ]);
  const refused = await staff(
    `staff_session=${token}`,
    'GET',
    '/v1/staff/users',
  );
  assert.equal(refused.status, 403);
  assert.equal(refused.body.code, 'SECOND_FACTOR_REQUIRED');
});

test('a database without migration 0026 refuses the session instead of letting it through', async () => {
  // This database has no staff_session_assurance table, so a lookup reads as "no second factor".
  const plain = new PGlite();
  const pq = createPgliteQuery(plain);
  const {sessionSecondFactorMethod} =
    await import('../src/partner-reporting/staff-second-factor.js');
  assert.equal(await sessionSecondFactorMethod(pq, 'any-session'), null);
  await plain.close();
});
