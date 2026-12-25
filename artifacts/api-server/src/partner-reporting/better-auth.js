// Open-source, self-hosted staff authentication via Better Auth backed by PostgreSQL.
//
// Supports email + password, passkeys (WebAuthn), email magic links, and agency OIDC/SAML SSO.
// Staff must also pass a second factor (an authenticator app with backup codes, or a passkey sign-in, which requires
// user verification). The password minimum of 8 characters is allowed by NIST SP 800-63B-4 only because of that
// requirement. staff-second-factor.js records which second factor each session passed, and the routes refuse a
// session with none.
// First-owner bootstrap: while no platform owner exists in staff_users, sign-up needs the server's OWNER_SETUP_CODE
// in the x-owner-setup-code header, and that account becomes the platform_admin owner. Once a
// platform owner exists, open sign-up closes automatically so only administrator-created staff
// accounts (matched by email) can register.
import {betterAuth} from 'better-auth';
import {createHash, timingSafeEqual} from 'node:crypto';
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from 'better-auth/api';
import {fromNodeHeaders, toNodeHandler} from 'better-auth/node';
import {bearer} from 'better-auth/plugins';
import {magicLink} from 'better-auth/plugins/magic-link';
import {twoFactor} from 'better-auth/plugins/two-factor';
import {stripTrailingSlashes} from '../lib/strip-trailing-slashes.js';
import {passkey} from '@better-auth/passkey';
import {sso} from '@better-auth/sso';
import {audit} from './audit-log.js';
import {sendEmailTelnyx} from './notice-delivery.js';
import {
  getPasswordMinimumLength,
  passwordLength,
  PASSWORD_LENGTH_FLOOR,
} from './password-policy.js';
import {
  clearWrongSecondFactorCodes,
  CODE_ENDPOINTS,
  enrolledSecondFactors,
  FACTOR_CHANGE_ENDPOINTS,
  hasEnrolledFactor,
  recordSessionSecondFactor,
  recordWrongSecondFactorCode,
  SECOND_FACTOR_ENDPOINTS,
  secondFactorLocked,
  sessionSecondFactorMethod,
} from './staff-second-factor.js';

function matchesOwnerSetupCode(expectedCode, suppliedCode) {
  if (
    typeof expectedCode !== 'string' ||
    !expectedCode ||
    typeof suppliedCode !== 'string' ||
    !suppliedCode ||
    suppliedCode.length > 512
  ) {
    return false;
  }
  const expectedDigest = createHash('sha256').update(expectedCode).digest();
  const suppliedDigest = createHash('sha256').update(suppliedCode).digest();
  return timingSafeEqual(expectedDigest, suppliedDigest);
}

// Better Auth endpoints that store a new password, and the body field that holds it.
const NEW_PASSWORD_FIELD = {
  '/sign-up/email': 'password',
  '/change-password': 'newPassword',
  '/reset-password': 'newPassword',
  '/set-password': 'newPassword',
};

function getPublicOrigin(env = {}) {
  const configured =
    typeof env.PUBLIC_ORIGIN === 'string' ? env.PUBLIC_ORIGIN.trim() : '';
  if (configured) return stripTrailingSlashes(configured);
  const devDomain =
    env.NODE_ENV !== 'production' && typeof env.REPLIT_DEV_DOMAIN === 'string'
      ? env.REPLIT_DEV_DOMAIN.trim()
      : '';
  return devDomain ? `https://${devDomain.replace(/^https?:\/\//, '')}` : '';
}

export const RLS_PLATFORM_AUTH_HOOKS_SCHEMA = [
  'drop policy if exists staff_users_platform_control_plane on staff_users',
  `create policy staff_users_platform_control_plane on staff_users
     using (current_user <> 'agency_tenant_runtime' and nullif(current_setting('app.agency_key', true), '') is null)
     with check (current_user <> 'agency_tenant_runtime' and nullif(current_setting('app.agency_key', true), '') is null)`,
  'drop policy if exists partner_users_platform_control_plane on partner_users',
  `create policy partner_users_platform_control_plane on partner_users
     using (current_user <> 'agency_tenant_runtime' and nullif(current_setting('app.agency_key', true), '') is null)
     with check (current_user <> 'agency_tenant_runtime' and nullif(current_setting('app.agency_key', true), '') is null)`,
];

export const DROP_LEGACY_OWNER_SETUP_CODES_SCHEMA = [
  'drop table if exists owner_setup_codes',
];

export const BETTER_AUTH_SCHEMA = [
  `create table if not exists "user" (
     id text primary key,
     name text not null,
     email text not null unique,
     "emailVerified" boolean not null default false,
     image text,
     "createdAt" timestamptz not null default now(),
     "updatedAt" timestamptz not null default now()
   )`,
  `create table if not exists "session" (
     id text primary key,
     "expiresAt" timestamptz not null,
     token text not null unique,
     "createdAt" timestamptz not null default now(),
     "updatedAt" timestamptz not null default now(),
     "ipAddress" text,
     "userAgent" text,
     "userId" text not null references "user"(id) on delete cascade
   )`,
  'create index if not exists session_user_id_idx on "session" ("userId")',
  `create table if not exists "account" (
     id text primary key,
     "accountId" text not null,
     "providerId" text not null,
     "userId" text not null references "user"(id) on delete cascade,
     "accessToken" text,
     "refreshToken" text,
     "idToken" text,
     "accessTokenExpiresAt" timestamptz,
     "refreshTokenExpiresAt" timestamptz,
     scope text,
     password text,
     "createdAt" timestamptz not null default now(),
     "updatedAt" timestamptz not null default now()
   )`,
  'create index if not exists account_user_id_idx on "account" ("userId")',
  `create table if not exists "verification" (
     id text primary key,
     identifier text not null,
     value text not null,
     "expiresAt" timestamptz not null,
     "createdAt" timestamptz not null default now(),
     "updatedAt" timestamptz not null default now()
   )`,
  'create index if not exists verification_identifier_idx on "verification" (identifier)',
  'alter table staff_users add column if not exists auth_user_id text unique references "user"(id) on delete set null',
  'alter table staff_users add column if not exists email text',
  `create unique index if not exists staff_users_platform_email_unique
     on staff_users (lower(email)) where email is not null and agency_key is null`,
  `do $$
     begin
       if exists (select 1 from pg_roles where rolname = 'agency_tenant_runtime') then
         grant select, insert, update, delete on "user", "session", "account", "verification" to agency_tenant_runtime;
       end if;
     end
   $$`,
];

export const BETTER_AUTH_PLUGINS_SCHEMA = [
  `create table if not exists passkey (
     id text primary key,
     name text,
     "publicKey" text not null,
     "userId" text not null references "user"(id) on delete cascade,
     "credentialID" text not null unique,
     counter integer not null default 0,
     "deviceType" text not null,
     "backedUp" boolean not null default false,
     transports text,
     "createdAt" timestamptz default now(),
     aaguid text
   )`,
  'create index if not exists passkey_user_id_idx on passkey ("userId")',
  `create table if not exists "ssoProvider" (
     id text primary key,
     issuer text not null,
     "oidcConfig" text,
     "samlConfig" text,
     "userId" text references "user"(id) on delete set null,
     "providerId" text not null unique,
     "organizationId" text,
     domain text not null
   )`,
  'create index if not exists sso_provider_domain_idx on "ssoProvider" (lower(domain))',
  `do $$
     begin
       if exists (select 1 from pg_roles where rolname = 'agency_tenant_runtime') then
         grant select, insert, update, delete on passkey, "ssoProvider" to agency_tenant_runtime;
       end if;
     end
   $$`,
];

// Drops leading characters that are not a letter or digit and trailing ".", "_" or "-". Written as loops because the
// regular expression /[._-]+$/ rescans a long run of separators from every start position.
function trimUsernameEdges(text) {
  let start = 0;
  let end = text.length;
  while (start < end && !/[a-z0-9]/.test(text[start])) start += 1;
  while (end > start && '._-'.includes(text[end - 1])) end -= 1;
  return text.slice(start, end);
}

function deriveUsername(name, email) {
  const fromName = trimUsernameEdges(
    String(name || '')
      .trim()
      .normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.'),
  ).slice(0, 32);
  if (fromName.length >= 3) return fromName;
  const localPart = String(email || '')
    .split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '')
    .replace(/^[^a-z0-9]+/, '')
    .slice(0, 32);
  return localPart.length >= 3 ? localPart : 'owner';
}

function buildTrustedOrigins(env, baseURL) {
  const origins = new Set();
  if (baseURL) origins.add(baseURL);
  const setupOrigin = getPublicOrigin(env);
  if (setupOrigin) origins.add(setupOrigin);
  if (typeof env.SSO_TRUSTED_ISSUER_ORIGINS === 'string') {
    for (const raw of env.SSO_TRUSTED_ISSUER_ORIGINS.split(',')) {
      try {
        const parsed = new URL(raw.trim());
        if (parsed.protocol === 'https:' && parsed.host) {
          origins.add(parsed.origin);
        }
      } catch {
        // Ignore malformed optional origin entries.
      }
    }
  }
  if (env.NODE_ENV !== 'production') {
    origins.add('http://localhost:22930');
    origins.add('http://127.0.0.1:22930');
    origins.add('http://localhost:8080');
    origins.add('http://127.0.0.1:8080');
  }
  return [...origins];
}

export async function deliverMagicLinkEmail(
  {email, url},
  env,
  fetcher = fetch,
) {
  const subject = 'Your one-time sign-in link';
  const body = `Open this one-time link to sign in:\n\n${url}\n\nThis link expires shortly. If you did not request it, ignore this email.`;

  if (
    env.TELNYX_API_KEY &&
    env.TELNYX_EMAIL_FROM_ADDRESS &&
    env.TELNYX_EMAIL_REPLY_TO &&
    env.TELNYX_EMAIL_INBOX_ID
  ) {
    const result = await sendEmailTelnyx(
      {
        to: email,
        subject,
        text: body,
      },
      env,
    );
    if (result.status !== 'queued') {
      throw new APIError('SERVICE_UNAVAILABLE', {
        message: result.errorMessage || 'Could not send sign-in email.',
      });
    }
    return;
  }

  if (env.RESEND_API_KEY && env.AUTH_EMAIL_FROM) {
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.AUTH_EMAIL_FROM,
        to: [email],
        subject,
        text: body,
      }),
    });
    if (!response.ok) {
      throw new APIError('SERVICE_UNAVAILABLE', {
        message: 'Email provider rejected the sign-in link request.',
      });
    }
    return;
  }

  throw new APIError('SERVICE_UNAVAILABLE', {
    message:
      'Email sign-in links are not configured on this server yet. Configure Telnyx email, or Resend with RESEND_API_KEY and AUTH_EMAIL_FROM, or sign in with your password, passkey, or agency SSO.',
  });
}

export function createStaffAuth({
  pool,
  query,
  env = process.env,
  sendMagicLink,
}) {
  if (!pool || !query) return null;
  const secret = env.BETTER_AUTH_SECRET || env.SESSION_SECRET;
  if (!secret || secret.length < 32) return null;

  const baseURL =
    getPublicOrigin(env) ||
    (env.NODE_ENV !== 'production' ? 'http://127.0.0.1:8080' : undefined);
  const trustedOrigins = buildTrustedOrigins(env, baseURL);
  let rpID;
  if (baseURL) {
    try {
      rpID = new URL(baseURL).hostname;
    } catch {
      rpID = undefined;
    }
  }

  return betterAuth({
    database: pool,
    secret,
    basePath: '/api/auth',
    ...(baseURL ? {baseURL} : {}),
    trustedOrigins,
    emailAndPassword: {
      enabled: true,
      // The fixed floor. The owner-set minimum is read live in the before hook below, because this value is
      // fixed when the auth instance is created and the instance is cached per process.
      minPasswordLength: PASSWORD_LENGTH_FLOOR,
      maxPasswordLength: 200,
    },
    hooks: {
      before: createAuthMiddleware(async ctx => {
        const field = NEW_PASSWORD_FIELD[ctx.path];
        const password = field ? ctx.body?.[field] : undefined;
        if (typeof password === 'string') {
          const minimum = await getPasswordMinimumLength(query);
          if (passwordLength(password) < minimum) {
            throw new APIError('BAD_REQUEST', {
              code: 'PASSWORD_TOO_SHORT',
              message: `Use at least ${minimum} characters.`,
            });
          }
        }
        // Too many wrong codes from an existing session lock code checks for a while.
        if (CODE_ENDPOINTS.has(ctx.path)) {
          const current = await getSessionFromCtx(ctx);
          if (
            current?.user?.id &&
            (await secondFactorLocked(query, current.user.id))
          )
            throw new APIError('TOO_MANY_REQUESTS', {
              code: 'ACCOUNT_TEMPORARILY_LOCKED',
              message: 'Too many wrong codes. Wait 15 minutes, then try again.',
            });
        }
        // Changing a second factor needs a session that has passed one, unless the person has none yet.
        if (FACTOR_CHANGE_ENDPOINTS.has(ctx.path)) {
          const current = await getSessionFromCtx(ctx);
          if (!current?.user?.id) return;
          const enrolled = await enrolledSecondFactors(query, current.user.id);
          if (
            hasEnrolledFactor(enrolled) &&
            !(await sessionSecondFactorMethod(query, current.session.id))
          ) {
            throw new APIError('FORBIDDEN', {
              code: 'SECOND_FACTOR_REQUIRED',
              message:
                'Enter a code from your authenticator app, or sign in with your passkey, before you change your second factor.',
            });
          }
        }
      }),
      after: createAuthMiddleware(async ctx => {
        const method = SECOND_FACTOR_ENDPOINTS[ctx.path];
        if (!method) return;
        if (
          CODE_ENDPOINTS.has(ctx.path) &&
          ctx.context.returned instanceof Error
        ) {
          const current = await getSessionFromCtx(ctx);
          if (current?.user?.id)
            await recordWrongSecondFactorCode(query, current.user.id);
          return;
        }
        // A session that was just created (passkey sign-in, a 2FA challenge answered at sign-in, or the first
        // verification of a new authenticator), else the session that sent the verification.
        let sessionId = ctx.context.newSession?.session?.id || null;
        if (!sessionId) {
          const returned = ctx.context.returned;
          const token =
            returned && !(returned instanceof Error) ? returned.token : null;
          if (typeof token === 'string' && token) {
            const rows = await query(
              'select id from "session" where token = $1',
              [token],
            );
            sessionId = rows[0]?.id || null;
          }
        }
        if (!sessionId) return;
        await recordSessionSecondFactor(query, sessionId, method);
        if (CODE_ENDPOINTS.has(ctx.path)) {
          const owner = await query(
            'select "userId" from "session" where id = $1',
            [sessionId],
          );
          if (owner[0])
            await clearWrongSecondFactorCodes(query, owner[0].userId);
        }
      }),
    },
    session: {
      expiresIn: 60 * 60 * 24, // 24 hours (NIST SP 800-63B-4 AAL2)
      updateAge: 60 * 60, // refresh hourly
    },
    plugins: [
      bearer(),
      passkey({
        rpName: 'Benefits Platform',
        ...(rpID ? {rpID} : {}),
        ...(baseURL ? {origin: baseURL} : {}),
        // User verification (PIN or biometric) is required at registration and at every sign-in. That is what lets
        // a passkey sign-in count as a second factor on its own.
        authenticatorSelection: {
          residentKey: 'preferred',
          userVerification: 'required',
        },
      }),
      twoFactor({
        issuer: 'Partner Portal JAWN',
        // People who have no password (invited by email link or agency SSO) can still enroll.
        allowPasswordless: true,
        totpOptions: {digits: 6, period: 30},
        backupCodeOptions: {
          amount: 10,
          length: 10,
          storeBackupCodes: 'encrypted',
        },
      }),
      magicLink({
        sendMagicLink: async ({email, url}) => {
          if (typeof sendMagicLink === 'function') {
            await sendMagicLink({email, url});
            return;
          }
          await deliverMagicLinkEmail({email, url}, env);
        },
      }),
      sso({
        domainVerification: {enabled: false},
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user, context) => {
            const owners = await query(
              'select 1 from staff_users where is_owner and agency_key is null limit 1',
            );
            if (!owners.length) {
              if (
                !matchesOwnerSetupCode(
                  env.OWNER_SETUP_CODE,
                  context?.headers?.get('x-owner-setup-code'),
                )
              ) {
                throw new APIError('FORBIDDEN', {
                  code: 'OWNER_SETUP_CODE_REQUIRED',
                  message:
                    'A valid owner setup code is required to create the first platform owner.',
                });
              }
              return {data: user};
            }
            const email = String(user.email || '')
              .trim()
              .toLowerCase();
            const invitedStaff = await query(
              `select id from staff_users
               where lower(email) = $1 and auth_user_id is null and disabled_at is null
               limit 1`,
              [email],
            );
            const invitedPartner = invitedStaff.length
              ? []
              : await query(
                  `select id from partner_users
                   where lower(email) = $1 and auth_user_id is null and disabled_at is null
                   limit 1`,
                  [email],
                );
            if (!invitedStaff.length && !invitedPartner.length) {
              throw new APIError('FORBIDDEN', {
                message:
                  'Open sign-up is closed. Ask a platform or agency administrator to invite you.',
              });
            }
            return {data: user};
          },
          after: async user => {
            const email = String(user.email || '')
              .trim()
              .toLowerCase();
            const displayName =
              String(user.name || '').trim() || email.split('@')[0] || 'Owner';
            const username = deriveUsername(displayName, email);

            // Claim first platform owner atomically when no platform owner exists yet.
            const createdOwner = await query(
              `insert into staff_users
                 (username, display_name, role, password_hash, is_owner, must_change_password, agency_key, auth_user_id, email)
               select $1, $2, 'platform_admin', 'better-auth-managed', true, false, null, $3, $4
               where not exists (
                 select 1 from staff_users where is_owner and agency_key is null
               )
               on conflict do nothing
               returning id, username`,
              [username, displayName, user.id, email],
            );
            if (createdOwner.length) {
              await audit(
                query,
                `staff:${createdOwner[0].username}`,
                'OWNER_CREATED',
                {
                  authProvider: 'better-auth',
                  username: createdOwner[0].username,
                },
              );
              return;
            }

            // Otherwise link to a pre-invited staff_users or partner_users row matching this email.
            const linkedStaff = await query(
              `update staff_users
               set auth_user_id = $1
               where lower(email) = $2 and auth_user_id is null and disabled_at is null
               returning id`,
              [user.id, email],
            );
            if (!linkedStaff.length) {
              await query(
                `update partner_users
                 set auth_user_id = $1
                 where lower(email) = $2 and auth_user_id is null and disabled_at is null`,
                [user.id, email],
              );
            }
          },
        },
      },
    },
  });
}

export function createBetterAuthExpressHandler(auth, query) {
  const handler = toNodeHandler(auth);
  return async (req, res, next) => {
    try {
      if (
        query &&
        req.method === 'POST' &&
        (req.path === '/api/auth/sso/register' ||
          req.originalUrl?.startsWith('/api/auth/sso/register'))
      ) {
        const {user, session} = await resolveBetterAuthSession(
          auth,
          req.headers,
        );
        if (!user?.id) {
          return res.status(401).json({
            success: false,
            error: 'Sign in as an administrator to register an SSO provider.',
          });
        }
        if (!(await sessionSecondFactorMethod(query, session?.id))) {
          return res.status(403).json({
            success: false,
            code: 'SECOND_FACTOR_REQUIRED',
            error:
              'Enter your second factor before registering an SSO provider.',
          });
        }
        const rows = await query(
          `select role from staff_users
           where auth_user_id = $1 and disabled_at is null and locked_at is null
             and role in ('platform_admin', 'admin')
           limit 1`,
          [user.id],
        );
        if (!rows.length) {
          return res.status(403).json({
            success: false,
            error: 'Only administrators can register an agency SSO provider.',
          });
        }
      }
      await handler(req, res);
    } catch (err) {
      next(err);
    }
  };
}

// The signed-in user and the session they hold, or nulls.
export async function resolveBetterAuthSession(auth, headers) {
  if (!auth) return {user: null, session: null};
  try {
    const result = await auth.api.getSession({
      headers: fromNodeHeaders(headers),
    });
    return {user: result?.user || null, session: result?.session || null};
  } catch {
    return {user: null, session: null};
  }
}

export async function resolveBetterAuthUser(auth, headers) {
  return (await resolveBetterAuthSession(auth, headers)).user;
}

export async function revokeCurrentBetterAuthSession(auth, headers) {
  if (!auth) return;
  try {
    await auth.api.signOut({
      headers: fromNodeHeaders(headers),
    });
  } catch {
    // Ignore already-expired or missing sessions during sign-out.
  }
}

export async function sendStaffInvite(
  auth,
  {email, displayName, headers = {}, callbackURL = '/staff/queue'},
) {
  if (!auth || !email) return false;
  try {
    await auth.api.signInMagicLink({
      body: {
        email,
        name: displayName || undefined,
        callbackURL,
      },
      headers: fromNodeHeaders(headers),
    });
    return true;
  } catch {
    return false;
  }
}
