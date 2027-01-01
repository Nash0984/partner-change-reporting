// Staff accounts, sign-in sessions and program access.
//
// Passwords follow NIST SP 800-63B-4 section 3.1.1.2 except for the minimum length. The owner set the
// minimum to 8 on December 19, 2026, and the platform owner can change it from 6 to 64 (password-policy.js;
// MINIMUM_PASSWORD_LENGTH below is the default). NIST sets 15 for sign-in with a password alone and allows 8 only
// when a second factor is also required. This service requires one: every staff session must pass an
// authenticator app code, a backup code or a passkey sign-in with user verification before any staff or platform
// route answers (staff-second-factor.js). A password or an email link alone reaches only sign-out, the session
// status and second factor enrollment, so the 8 character minimum is paired with a required second factor. The
// other rules: at most 200 characters, no other
// composition rules, never a forced change, checked against the username, the display name, the
// service's own name, runs of repeated, sequential or keyboard-row characters, one chunk repeated, and
// the Have I Been Pwned Pwned Passwords list of breached passwords (k-anonymity range API: only the
// first 5 hex characters of the SHA-1 leave the server, with padding on). Each is normalized to Unicode NFKC
// and stored with scrypt at N=2^17, r=8, p=1 (OWASP Password Storage Cheat Sheet; Argon2id needs Node
// 24.7 and this service runs on Node 22). An account locks after 100 failed sign-ins in a row (section
// 3.2.2); an admin unlocks it with a new temporary password.
//
// Sessions follow OWASP ASVS 5.0: a 256-bit random token in an HttpOnly cookie, stored only as its
// SHA-256 (7.2.3), a new token at every sign-in (7.2.4), all of a person's sessions ended when their
// account is turned off or their password changes (7.4.2). A session ends after 1 hour idle or 24 hours
// (NIST SP 800-63B-4 AAL2 reauthentication).
import crypto from 'node:crypto';
import {promisify} from 'node:util';
import {audit} from './audit-log.js';
import {sendStaffInvite} from './better-auth.js';
import {isStorableText} from './rules.js';
import {ALL_PROGRAM_KEYS} from '../eligibility/program-catalog.js';
import {clampMinimumLength, isPlatformOwner} from './password-policy.js';
import {
  describeSecondFactor,
  resetSecondFactor,
  secondFactorRefusal,
  sessionSecondFactorMethod,
} from './staff-second-factor.js';

export const PLATFORM_ROLES = ['platform_operator', 'platform_admin'];
export const ROLES = [
  'caseworker',
  'eligibility_supervisor',
  'vita_preparer',
  'vita_quality_reviewer',
  'vita_site_coordinator',
  'admin',
  ...PLATFORM_ROLES,
];
export const PROGRAMS_STAFF_CAN_REVIEW = ALL_PROGRAM_KEYS;
export const MINIMUM_PASSWORD_LENGTH = 8;
export const MAXIMUM_PASSWORD_LENGTH = 200;
export const MAXIMUM_FAILED_SIGN_INS = 100;
export const IDLE_MINUTES = 60;
export const ABSOLUTE_HOURS = 24;
export const TEMPORARY_PASSWORD_HOURS = 24;
export const SESSION_COOKIE = 'staff_session';

export const STAFF_SCHEMA = [
  `create table if not exists staff_users (
     id serial primary key, username text not null unique, display_name text not null,
     role text not null, password_hash text not null,
     is_owner boolean not null default false, must_change_password boolean not null default true,
     password_set_at timestamptz not null default now(), failed_sign_ins int not null default 0,
     locked_at timestamptz, disabled_at timestamptz, created_at timestamptz not null default now())`,
  'alter table staff_users drop constraint if exists staff_users_role_check',
  'create unique index if not exists staff_users_one_owner on staff_users (is_owner) where is_owner',
  `create table if not exists staff_sessions (
     token_hash text primary key, user_id int not null references staff_users(id) on delete cascade,
     created_at timestamptz not null default now(), last_seen_at timestamptz not null default now())`,
  'create index if not exists staff_sessions_user on staff_sessions (user_id)',
  `create table if not exists staff_program_assignments (
     user_id int not null references staff_users(id) on delete cascade,
     program text not null, primary key (user_id, program))`,
  'alter table staff_program_assignments drop constraint if exists staff_program_assignments_program_check',
];

const SCRYPT = {
  N: 2 ** 17,
  r: 8,
  p: 1,
  keyLength: 32,
  maxmem: 256 * 1024 * 1024,
};
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const sha256hex = text =>
  crypto.createHash('sha256').update(text).digest('hex');
const json = (status, body, headers) =>
  headers ? {status, body, headers} : {status, body};
const ADMIN_ROLES = ['admin', 'platform_admin'];
export async function checkOwnerBootstrapState(q) {
  // The platform owner only. An agency's owner does not close platform setup.
  const ownerExists =
    (
      await q(
        'select 1 from staff_users where is_owner and agency_key is null limit 1',
      )
    ).length > 0;
  return {ownerExists};
}

// Async scrypt runs on the thread pool, so a sign-in does not stall other requests on the same instance.
const scrypt = promisify(crypto.scrypt);

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(
    password.normalize('NFKC'),
    salt,
    SCRYPT.keyLength,
    SCRYPT,
  );
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function checkPassword(password, stored) {
  const [scheme, n, r, p, salt, hash] = String(stored).split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scrypt(
    String(password).normalize('NFKC'),
    Buffer.from(salt, 'base64'),
    expected.length,
    {N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem},
  );
  return (
    actual.length === expected.length &&
    crypto.timingSafeEqual(actual, expected)
  );
}
// Checked when the username is unknown, so a missing account takes as long to refuse as a wrong password.
export const DUMMY_PASSWORD_HASH = await hashPassword(
  'placeholder-password-never-used',
);

// Have I Been Pwned range lookup. Tests replace it; production uses fetch with a 3 second limit.
let fetchBreachRange = async prefix => {
  const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
    headers: {'Add-Padding': 'true'},
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`Pwned Passwords answered ${res.status}`);
  return res.text();
};
export function setBreachRangeLookup(fn) {
  fetchBreachRange = fn;
}

// true when the password is in the breached list, false when not, null when the list could not be read.
export async function isBreached(password) {
  // The Pwned Passwords range API is keyed by the SHA-1 of the password, so SHA-1 is the protocol here. The digest is
  // never stored or used to authenticate; only its first 5 characters leave the server.
  const sha1 = crypto
    .createHash('sha1') // NOSONAR
    .update(password.normalize('NFKC'), 'utf8')
    .digest('hex')
    .toUpperCase();
  try {
    const body = await fetchBreachRange(sha1.slice(0, 5));
    return body.split('\n').some(line => {
      const [suffix, count] = line.trim().split(':');
      return suffix === sha1.slice(5) && Number(count) > 0;
    });
  } catch {
    return null;
  }
}

const KEYBOARD_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1234567890'];
// Runs of 6 or more of the same character, of letters or digits in order, or along a keyboard row,
// either way; or the whole password made of one chunk repeated.
// True when the text is one chunk of one or more characters repeated at least twice. A backreference pattern such as
// /^(.{1,}?)\1+$/ retries every chunk length and takes super-linear time on long input.
function isRepeatedChunk(text) {
  const chars = [...text];
  const length = chars.length;
  for (let size = 1; size * 2 <= length; size += 1) {
    if (length % size !== 0) continue;
    let repeats = true;
    for (let i = size; i < length; i += 1) {
      if (chars[i] !== chars[i - size]) {
        repeats = false;
        break;
      }
    }
    if (repeats) return true;
  }
  return false;
}

function hasRun(text) {
  if (/(.)\1{5}/u.test(text)) return true;
  const lower = text.toLowerCase();
  if (isRepeatedChunk(lower.replace(/\s+/g, ''))) return true;
  for (const row of KEYBOARD_ROWS) {
    for (let i = 0; i + 6 <= row.length; i++) {
      const run = row.slice(i, i + 6);
      if (lower.includes(run) || lower.includes([...run].reverse().join('')))
        return true;
    }
  }
  const codes = Array.from(lower, c => c.codePointAt(0));
  let up = 1,
    down = 1;
  for (let i = 1; i < codes.length; i++) {
    up = codes[i] === codes[i - 1] + 1 ? up + 1 : 1;
    down = codes[i] === codes[i - 1] - 1 ? down + 1 : 1;
    if (up >= 6 || down >= 6) return true;
  }
  return false;
}

// Problems with a new password, in plain words. Empty when it is acceptable.
// minimumLength is the live owner-set minimum (password-policy.js). It is held between the fixed floor of 6 and
// the ceiling of 64, so a missing or bad value cannot lower the minimum below the floor.
export function passwordProblems(
  password,
  {
    username = '',
    displayName = '',
    minimumLength = MINIMUM_PASSWORD_LENGTH,
  } = {},
) {
  const minimum = clampMinimumLength(minimumLength);
  if (typeof password !== 'string' || !isStorableText(password))
    return ['Send the password as plain text.'];
  const length = Array.from(password.normalize('NFKC')).length;
  if (length < minimum)
    return [
      `Use at least ${minimum} characters. A few ordinary words in a row works well.`,
    ];
  if (length > MAXIMUM_PASSWORD_LENGTH)
    return [`Use ${MAXIMUM_PASSWORD_LENGTH} characters or fewer.`];
  const lower = password.toLowerCase();
  const context = [
    username,
    ...String(displayName).split(/\s+/),
    'partner',
    'change reporting',
    'password',
  ]
    .map(w => w.toLowerCase().trim())
    .filter(w => w.length >= 4);
  if (context.some(w => lower.includes(w)))
    return ['Leave out your name, your username and the name of this service.'];
  if (hasRun(password))
    return [
      'Leave out long runs of one character or of letters or numbers in order.',
    ];
  return [];
}

// passwordProblems plus the breached-password list. A list that cannot be read is logged by the caller
// and does not block the change, so an outage at the list does not lock staff out.
export async function newPasswordProblems(password, context) {
  const problems = passwordProblems(password, context);
  if (problems.length) return {problems, breachCheck: 'skipped'};
  const breached = await isBreached(password);
  if (breached)
    return {
      problems: [
        'This password is in a public list of breached passwords. Choose another.',
      ],
      breachCheck: 'found',
    };
  return {
    problems: [],
    breachCheck: breached === null ? 'unavailable' : 'clear',
  };
}

function cookieValue(headers) {
  const header = String(headers.cookie || '');
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return rest.join('=');
  }
  return '';
}
function bearerValue(headers) {
  const auth = String(headers.authorization || '');
  const m = /^Bearer\s+([A-Za-z0-9_-]{43})$/.exec(auth.trim());
  return m ? m[1] : '';
}
function sessionTokenFrom(headers) {
  return cookieValue(headers) || bearerValue(headers);
}
const sessionCookie = (token, maxAge) =>
  `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

const publicUser = (row, programs) => ({
  username: row.username,
  displayName: row.display_name,
  email: row.email || null,
  role: row.role,
  isOwner: row.is_owner,
  agencyKey: row.agency_key || null,
  mustChangePassword: false,
  programs,
  status: row.disabled_at ? 'turned off' : row.locked_at ? 'locked' : 'active',
  // Present on the account list only.
  ...(row.two_factor_enabled === undefined
    ? {}
    : {
        secondFactor: {
          authenticator: Boolean(row.two_factor_enabled),
          passkeys: Number(row.passkey_count) || 0,
        },
      }),
});

async function programsOf(q, userId) {
  return (
    await q(
      'select program from staff_program_assignments where user_id = $1 order by program',
      [userId],
    )
  ).map(r => r.program);
}

// The signed-in staff member for this request, or null. Ends sessions past their limits.
export async function currentStaff(q, req) {
  if (req.betterAuthUser?.id) {
    const agencyKey = req.agencyKey || null;
    const rows = await q(
      `select * from staff_users
       where auth_user_id = $1
         and disabled_at is null
         and locked_at is null
         and (agency_key is not distinct from $2 or agency_key is null)
       order by (agency_key is not distinct from $2) desc
       limit 1`,
      [req.betterAuthUser.id, agencyKey],
    );
    if (rows.length) {
      const user = rows[0];
      return {
        ...user,
        programs: await programsOf(q, user.id),
        tokenHash: null,
        authProvider: 'better-auth',
        authUserId: req.betterAuthUser.id,
        // The second factor this Better Auth session passed, or null for a password, email link or SSO alone.
        secondFactorMethod: await sessionSecondFactorMethod(
          q,
          req.betterAuthSession?.id,
        ),
      };
    }
  }
  const token = sessionTokenFrom(req.headers);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const rows = await q(
    `update staff_sessions s set last_seen_at = now()
     from staff_users u
     where s.token_hash = $1 and u.id = s.user_id and u.disabled_at is null and u.locked_at is null
       and s.last_seen_at > now() - make_interval(mins => $2) and s.created_at > now() - make_interval(hours => $3)
     returning u.*, s.second_factor_method`,
    [sha256hex(token), IDLE_MINUTES, ABSOLUTE_HOURS],
  );
  if (!rows.length) {
    await q('delete from staff_sessions where token_hash = $1', [
      sha256hex(token),
    ]);
    return null;
  }
  const user = rows[0];
  return {
    ...user,
    programs: await programsOf(q, user.id),
    tokenHash: sha256hex(token),
    authUserId: user.auth_user_id || null,
    secondFactorMethod: user.second_factor_method || null,
  };
}

async function signOut(q, req, staff) {
  if (staff.tokenHash) {
    await q('delete from staff_sessions where token_hash = $1', [
      staff.tokenHash,
    ]);
  }
  await audit(q, `staff:${staff.username}`, 'STAFF_SIGNED_OUT', {ip: req.ip});
  return json(200, {success: true}, {'Set-Cookie': sessionCookie('', 0)});
}

function accountFields(b) {
  const problems = [];
  const username =
    typeof b.username === 'string' ? b.username.trim().toLowerCase() : '';
  const displayName =
    typeof b.displayName === 'string' ? b.displayName.trim() : '';
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!USERNAME.test(username))
    problems.push(
      'username is 3 to 32 lowercase letters, digits, dots, dashes or underscores.',
    );
  if (
    !isStorableText(displayName) ||
    displayName.length < 1 ||
    displayName.length > 100
  )
    problems.push('displayName is 1 to 100 characters.');
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email))
    problems.push('email must be a valid email address.');
  return {username, displayName, email, problems};
}

function programList(value) {
  if (
    !Array.isArray(value) ||
    value.some(p => !PROGRAMS_STAFF_CAN_REVIEW.includes(p))
  )
    return null;
  return [...new Set(value)].sort((a, b) => a.localeCompare(b));
}

async function setPrograms(q, userId, programs) {
  await q('delete from staff_program_assignments where user_id = $1', [userId]);
  for (const program of programs)
    await q(
      'insert into staff_program_assignments (user_id, program) values ($1, $2)',
      [userId, program],
    );
}

async function listUsers(q, agencyKey = null) {
  const rows = await q(
    `select s.*,
            coalesce(u."twoFactorEnabled", false) as two_factor_enabled,
            (select count(*)::int from passkey p where p."userId" = s.auth_user_id) as passkey_count
     from staff_users s left join "user" u on u.id = s.auth_user_id
     where s.agency_key is not distinct from $1 order by s.username`,
    [agencyKey],
  );
  const out = [];
  for (const row of rows)
    out.push(publicUser(row, await programsOf(q, row.id)));
  return json(200, {success: true, users: out});
}

async function createUser(q, req, staff) {
  const b = req.body || {};
  const fields = accountFields(b);
  const allowedRoles = staff.role === 'platform_admin' ? PLATFORM_ROLES : ROLES;
  if (!allowedRoles.includes(b.role))
    fields.problems.push(`role is one of: ${allowedRoles.join(', ')}.`);
  const isPlatformRole = PLATFORM_ROLES.includes(b.role);
  const programs = isPlatformRole ? [] : programList(b.programs ?? []);
  if (!programs)
    fields.problems.push(
      `programs is a list drawn from: ${PROGRAMS_STAFF_CAN_REVIEW.join(', ')}.`,
    );
  if (fields.problems.length)
    return json(422, {
      success: false,
      error: fields.problems[0],
      details: fields.problems,
    });
  const emailTaken = await q(
    'select 1 from staff_users where lower(email) = $1 limit 1',
    [fields.email],
  );
  if (emailTaken.length)
    return json(409, {
      success: false,
      error: 'That email address is already in use.',
    });
  let row;
  try {
    row = (
      await q(
        `insert into staff_users
           (username, display_name, email, role, password_hash, must_change_password)
         values ($1, $2, $3, $4, 'better-auth-managed', false) returning *`,
        [fields.username, fields.displayName, fields.email, b.role],
      )
    )[0];
  } catch (err) {
    if (err && err.code === '23505')
      return json(409, {
        success: false,
        error: 'That username or email address is already in use.',
      });
    throw err;
  }
  await setPrograms(q, row.id, programs);
  const inviteSent = await sendStaffInvite(req.staffAuth, {
    email: row.email,
    displayName: row.display_name,
    headers: req.headers,
  });
  await audit(q, `staff:${staff.username}`, 'STAFF_CREATED', {
    ip: req.ip,
    username: row.username,
    role: row.role,
    programs,
    inviteSent,
  });
  return json(201, {
    success: true,
    user: publicUser(row, programs),
    inviteSent,
    note: inviteSent
      ? `Invitation sent to ${row.email}. ${row.display_name} can open the one-time link to sign in and set up a passkey or password.`
      : `Account created for ${row.email}. ${row.display_name} can sign in with Better Auth, a passkey, or agency SSO.`,
  });
}

async function targetUser(q, username, req = null) {
  const agencyKey = req?.agencyKey || null;
  return USERNAME.test(username)
    ? (
        await q(
          'select * from staff_users where username = $1 and agency_key is not distinct from $2',
          [username, agencyKey],
        )
      )[0]
    : undefined;
}

// Turn an account off or back on. Turning it back on, or a reset, gives a new temporary password.
async function setStatus(q, req, staff, username) {
  const b = req.body || {};
  const row = await targetUser(q, username, req);
  if (!row)
    return json(404, {
      success: false,
      error: 'No staff account has that username.',
    });
  if (typeof b.active !== 'boolean')
    return json(422, {success: false, error: 'Send active as true or false.'});
  if (row.id === staff.id)
    return json(409, {
      success: false,
      error: 'You cannot change your own account here.',
    });
  if (row.is_owner)
    return json(409, {
      success: false,
      error:
        'Only the owner can manage the owner account, from their own sign-in.',
    });
  if (staff.role === 'platform_admin' && !PLATFORM_ROLES.includes(row.role))
    return json(403, {
      success: false,
      error: 'Platform administrators can only manage platform accounts.',
    });
  if (b.active && !row.disabled_at && !row.locked_at)
    return json(409, {
      success: false,
      error: 'This account is already active.',
    });
  if (!b.active) {
    await q('update staff_users set disabled_at = now() where id = $1', [
      row.id,
    ]);
    await q('delete from staff_sessions where user_id = $1', [row.id]);
    if (row.auth_user_id) {
      await q('delete from "session" where "userId" = $1', [row.auth_user_id]);
    }
    await audit(q, `staff:${staff.username}`, 'STAFF_TURNED_OFF', {
      ip: req.ip,
      username: row.username,
    });
    return json(200, {
      success: true,
      user: publicUser(
        {...row, disabled_at: new Date()},
        await programsOf(q, row.id),
      ),
    });
  }
  const updated = (
    await q(
      `update staff_users set disabled_at = null, locked_at = null, failed_sign_ins = 0
       where id = $1 returning *`,
      [row.id],
    )
  )[0];
  await q('delete from staff_sessions where user_id = $1', [row.id]);
  if (row.auth_user_id) {
    await q('delete from "session" where "userId" = $1', [row.auth_user_id]);
  }
  await audit(q, `staff:${staff.username}`, 'STAFF_TURNED_ON', {
    ip: req.ip,
    username: row.username,
  });
  return json(200, {
    success: true,
    user: publicUser(updated, await programsOf(q, row.id)),
    note: `${row.display_name} can now sign in again.`,
  });
}

// The platform owner removes another staff member's authenticator app, backup codes and passkeys, and ends their
// sessions. The person enrolls again at their next sign-in. Each reset is audit-logged.
async function resetStaffSecondFactor(q, req, staff, username) {
  if (!isPlatformOwner(staff))
    return json(403, {
      success: false,
      error: 'Only the platform owner can reset a second factor.',
    });
  const row = await targetUser(q, username, req);
  if (!row)
    return json(404, {
      success: false,
      error: 'No staff account has that username.',
    });
  if (row.id === staff.id)
    return json(409, {
      success: false,
      error:
        'You cannot reset your own second factor here. Use one of your backup codes to sign in, then set up a new authenticator.',
    });
  if (!row.auth_user_id)
    return json(409, {
      success: false,
      error: 'This person has not signed in yet, so there is nothing to reset.',
    });
  const removed = await resetSecondFactor(q, row.auth_user_id);
  await audit(q, `staff:${staff.username}`, 'STAFF_SECOND_FACTOR_RESET', {
    ip: req.ip,
    username: row.username,
    ...removed,
  });
  return json(200, {
    success: true,
    user: publicUser(row, await programsOf(q, row.id)),
    removed,
    note: `${row.display_name} will set up a new second factor at their next sign-in.`,
  });
}

async function setProgramAccess(q, req, staff, username) {
  const row = await targetUser(q, username, req);
  if (!row)
    return json(404, {
      success: false,
      error: 'No staff account has that username.',
    });
  if (PLATFORM_ROLES.includes(row.role))
    return json(422, {
      success: false,
      error: 'Platform accounts do not have agency program assignments.',
    });
  const programs = programList((req.body || {}).programs);
  if (!programs)
    return json(422, {
      success: false,
      error: `Send programs as a list drawn from: ${PROGRAMS_STAFF_CAN_REVIEW.join(', ')}.`,
    });
  await setPrograms(q, row.id, programs);
  await audit(q, `staff:${staff.username}`, 'PROGRAM_ACCESS_CHANGED', {
    ip: req.ip,
    username: row.username,
    programs,
  });
  return json(200, {success: true, user: publicUser(row, programs)});
}

// Routes under /v1/staff that manage sign-in and accounts. Returns null for any other path, so the
// caller can go on to the review routes with the signed-in staff member it gets back.
export async function staffAccountRoutes(q, req, env, rateCheck) {
  const {method, path} = req;
  if (method === 'GET' && path === '/v1/staff/owner-setup/status') {
    // On an agency's own address the platform owner is out of sight. Staff accounts there mean setup is done.
    const ownerExists =
      (await checkOwnerBootstrapState(q)).ownerExists ||
      (await q('select 1 from staff_users limit 1')).length > 0;
    return {
      response: json(200, {
        success: true,
        ownerExists,
        setupCodeRequired: !ownerExists && Boolean(env.OWNER_SETUP_CODE),
      }),
    };
  }
  const staff = await currentStaff(q, req);
  if (!staff) {
    // A request with no well-formed session cookie attempted nothing, such as the page checking whether
    // anyone is signed in. A well-formed cookie that opens no session is logged, at most 100 times a
    // minute per address, so nobody can fill the audit log without signing in.
    if (
      /^[A-Za-z0-9_-]{43}$/.test(sessionTokenFrom(req.headers)) &&
      (await rateCheck(q, 'staff-refused:' + req.ip)) <= 100
    )
      await audit(q, 'staff:unknown', 'STAFF_ACCESS_REFUSED', {
        ip: req.ip,
        path: req.path.slice(0, 100),
      });
    return {
      response: json(401, {success: false, error: 'Sign in to continue.'}),
    };
  }
  if (!ROLES.includes(staff.role)) {
    await q('delete from staff_sessions where token_hash = $1', [
      staff.tokenHash,
    ]);
    return {
      response: json(403, {
        success: false,
        error: 'This account role is not available in this service.',
      }),
    };
  }
  if (method === 'GET' && path === '/v1/staff/session')
    return {
      response: json(200, {
        success: true,
        user: publicUser(staff, staff.programs),
        secondFactor: await describeSecondFactor(q, staff),
      }),
    };
  if (method === 'POST' && path === '/v1/staff/sign-out')
    return {response: await signOut(q, req, staff)};
  // Everything else needs a session that passed a second factor. Enrollment and the code prompt are Better Auth
  // routes under /api/auth, not here.
  const refusal = secondFactorRefusal(staff);
  if (refusal) {
    if ((await rateCheck(q, 'staff-second-factor-refused:' + req.ip)) <= 100)
      await audit(q, `staff:${staff.username}`, 'ACCESS_REFUSED', {
        ip: req.ip,
        path: req.path.slice(0, 100),
        reason: 'second factor needed',
      });
    return {response: json(refusal.status, refusal.body)};
  }
  const userManagement =
    path === '/v1/staff/users' || path.startsWith('/v1/staff/users/');
  const agencyAudit = path === '/v1/staff/audit';
  if (
    (userManagement && !ADMIN_ROLES.includes(staff.role)) ||
    (agencyAudit && staff.role !== 'admin')
  ) {
    await audit(q, `staff:${staff.username}`, 'ACCESS_REFUSED', {
      ip: req.ip,
      path: req.path,
      reason: 'admin role needed',
    });
    return {
      response: json(403, {
        success: false,
        error: 'Only an administrator can do this.',
      }),
    };
  }
  if (path === '/v1/staff/users' && method === 'GET')
    return {response: await listUsers(q, req.agencyKey || null)};
  if (path === '/v1/staff/users' && method === 'POST')
    return {response: await createUser(q, req, staff)};
  const m = path.match(
    /^\/v1\/staff\/users\/([^/]+)\/(status|program-access|second-factor-reset)$/,
  );
  if (m && method === 'POST') {
    let username;
    try {
      username = decodeURIComponent(m[1]);
    } catch {
      username = '';
    }
    const handlers = {
      status: setStatus,
      'program-access': setProgramAccess,
      'second-factor-reset': resetStaffSecondFactor,
    };
    return {response: await handlers[m[2]](q, req, staff, username)};
  }
  return {staff};
}
