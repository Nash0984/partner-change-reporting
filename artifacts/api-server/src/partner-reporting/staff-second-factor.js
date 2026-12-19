// Second factor for staff sign-in.
//
// NIST SP 800-63B-4 allows an 8 character password only when a second factor is also required. This module is the
// server side of that requirement. Better Auth's two-factor plugin (TOTP and backup codes) and the passkey plugin
// do the enrollment and the checks. This module records, per Better Auth session, which second factor the session
// passed, and every staff and platform route refuses a session that has none.
//
// What counts as a second factor for a session:
//   passkey       a passkey sign-in. The passkey plugin requires user verification (PIN or biometric), so the
//                 sign-in proves possession of the device and knowledge or presence of the person.
//   totp          a 6 digit code from an authenticator app.
//   backup_code   a single-use backup code.
// A password alone, a magic link alone and an agency SSO sign-in alone count as none of these.
// Postgres codes for a table or column that migration 0026 has not created yet.
const isMissingDatabaseObject = error =>
  error?.code === '42P01' || error?.code === '42703';

export const SECOND_FACTOR_METHODS = ['passkey', 'totp', 'backup_code'];

// Migration 0026. Better Auth's two-factor tables (column names and types follow the plugin's schema), the table
// that records the second factor each session passed, and a column for the cookie sessions that predate Better Auth.
export const STAFF_SECOND_FACTOR_SCHEMA = [
  'alter table "user" add column if not exists "twoFactorEnabled" boolean default false',
  `create table if not exists "twoFactor" (
     id text primary key,
     secret text not null,
     "backupCodes" text not null,
     "userId" text not null references "user"(id) on delete cascade,
     verified boolean default true,
     "failedVerificationCount" integer default 0,
     "lockedUntil" timestamptz
   )`,
  'create index if not exists two_factor_user_id_idx on "twoFactor" ("userId")',
  `create table if not exists staff_session_assurance (
     session_id text primary key references "session"(id) on delete cascade,
     method text not null check (method in ('passkey', 'totp', 'backup_code')),
     verified_at timestamptz not null default now()
   )`,
  // Cookie sessions from before Better Auth. No code sets this column, so such a session never passes the
  // second factor check. Test fixtures set it to build a signed-in staff member without a browser.
  'alter table staff_sessions add column if not exists second_factor_method text',
  `do $$
     begin
       if exists (select 1 from pg_roles where rolname = 'agency_tenant_runtime') then
         grant select, insert, update, delete on "twoFactor", staff_session_assurance to agency_tenant_runtime;
       end if;
     end
   $$`,
];

// The Better Auth endpoints whose success proves a second factor, and the method each one proves.
// The endpoints that check a code. A wrong code on them from an existing session is counted (see below).
export const CODE_ENDPOINTS = new Set([
  '/two-factor/verify-totp',
  '/two-factor/verify-backup-code',
]);

export const SECOND_FACTOR_ENDPOINTS = {
  '/passkey/verify-authentication': 'passkey',
  '/two-factor/verify-totp': 'totp',
  '/two-factor/verify-backup-code': 'backup_code',
};

// Endpoints that add, show or remove a second factor. A session that has not passed a second factor may use them
// only while the person has none enrolled, which is the first enrollment. Otherwise a password or a magic link
// alone could add an attacker's own passkey and sign in with it.
export const FACTOR_CHANGE_ENDPOINTS = new Set([
  '/passkey/generate-register-options',
  '/passkey/verify-registration',
  '/two-factor/enable',
  '/two-factor/disable',
  '/two-factor/get-totp-uri',
  '/two-factor/generate-backup-codes',
]);

export async function recordSessionSecondFactor(query, sessionId, method) {
  if (!sessionId || !SECOND_FACTOR_METHODS.includes(method)) return;
  await query(
    `insert into staff_session_assurance (session_id, method)
     values ($1, $2)
     on conflict (session_id) do update set method = excluded.method, verified_at = now()`,
    [sessionId, method],
  );
}

// The second factor method this Better Auth session passed, or null. A database without migration 0026 reads as
// null, so the session is refused rather than let through.
export async function sessionSecondFactorMethod(q, sessionId) {
  if (!sessionId) return null;
  try {
    const rows = await q(
      'select method from staff_session_assurance where session_id = $1',
      [sessionId],
    );
    return rows[0]?.method || null;
  } catch (error) {
    if (isMissingDatabaseObject(error)) return null;
    throw error;
  }
}

// What a person has enrolled: an authenticator app (with backup codes) and passkeys.
export async function enrolledSecondFactors(q, authUserId) {
  if (!authUserId) return {authenticator: false, passkeys: 0};
  try {
    const rows = await q(
      `select coalesce((select "twoFactorEnabled" from "user" where id = $1), false) as authenticator,
              (select count(*)::int from passkey where "userId" = $1) as passkeys`,
      [authUserId],
    );
    return {
      authenticator: Boolean(rows[0]?.authenticator),
      passkeys: Number(rows[0]?.passkeys) || 0,
    };
  } catch (error) {
    if (isMissingDatabaseObject(error))
      return {authenticator: false, passkeys: 0};
    throw error;
  }
}

export const hasEnrolledFactor = enrolled =>
  enrolled.authenticator || enrolled.passkeys > 0;

// The state the web app reads to decide between the app, the code prompt and the enrollment screen.
export async function describeSecondFactor(q, staff) {
  const enrolled = await enrolledSecondFactors(q, staff.authUserId);
  return {
    required: true,
    satisfied: Boolean(staff.secondFactorMethod),
    method: staff.secondFactorMethod || null,
    authenticatorEnrolled: enrolled.authenticator,
    passkeys: enrolled.passkeys,
  };
}

// The refusal for a signed-in session that has not passed a second factor. null when it has.
export function secondFactorRefusal(staff) {
  if (staff.secondFactorMethod) return null;
  return {
    status: 403,
    body: {
      success: false,
      code: 'SECOND_FACTOR_REQUIRED',
      error:
        'Set up and enter your second factor to continue. Sign-in with a password or an email link alone is not enough.',
    },
  };
}

// Removes a person's authenticator app, backup codes and passkeys, and ends their sessions, so their next sign-in
// goes through enrollment again. Returns what it removed.
export async function resetSecondFactor(q, authUserId) {
  const enrolled = await enrolledSecondFactors(q, authUserId);
  await q('delete from "twoFactor" where "userId" = $1', [authUserId]);
  await q('update "user" set "twoFactorEnabled" = false where id = $1', [
    authUserId,
  ]);
  await q('delete from passkey where "userId" = $1', [authUserId]);
  // Deleting a session removes its assurance row with it (on delete cascade).
  const ended = await q(
    'delete from "session" where "userId" = $1 returning id',
    [authUserId],
  );
  return {
    authenticatorRemoved: enrolled.authenticator,
    passkeysRemoved: enrolled.passkeys,
    sessionsEnded: ended.length,
  };
}

// Wrong codes from a session that already exists (an email link session stepping up, or someone enrolling) are not
// counted by Better Auth, which counts only the sign-in challenge. Without a count, a session reached by an email link
// could guess 6 digit codes. These use the plugin's own columns and its defaults: 10 wrong codes in a row lock code
// checks for the account for 15 minutes, and a right code clears the count.
export const MAX_WRONG_CODES = 10;
export const LOCK_MINUTES = 15;

export async function secondFactorLocked(q, authUserId) {
  const rows = await q(
    'select 1 from "twoFactor" where "userId" = $1 and "lockedUntil" > now() limit 1',
    [authUserId],
  );
  return rows.length > 0;
}

export async function recordWrongSecondFactorCode(q, authUserId) {
  await q(
    `update "twoFactor"
        set "failedVerificationCount" = coalesce("failedVerificationCount", 0) + 1,
            "lockedUntil" = case
              when coalesce("failedVerificationCount", 0) + 1 >= $2
              then now() + make_interval(mins => $3)
              else "lockedUntil" end
      where "userId" = $1`,
    [authUserId, MAX_WRONG_CODES, LOCK_MINUTES],
  );
}

export async function clearWrongSecondFactorCodes(q, authUserId) {
  await q(
    `update "twoFactor" set "failedVerificationCount" = 0, "lockedUntil" = null
      where "userId" = $1`,
    [authUserId],
  );
}
