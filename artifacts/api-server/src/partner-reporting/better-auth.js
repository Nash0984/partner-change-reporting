// Open-source, self-hosted staff authentication via Better Auth backed by PostgreSQL.
//
// First-owner bootstrap: while no platform owner exists in staff_users, the first person who
// creates an account via Better Auth automatically becomes the platform_admin owner. Once a
// platform owner exists, open sign-up closes automatically so only administrator-created staff
// accounts (matched by email) can register.
import {betterAuth} from 'better-auth';
import {APIError} from 'better-auth/api';
import {fromNodeHeaders, toNodeHandler} from 'better-auth/node';
import {audit} from './audit-log.js';
import {getOwnerSetupOrigin} from './owner-setup-code.js';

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

function deriveUsername(name, email) {
  const fromName = String(name || '')
    .trim()
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^[^a-z0-9]+|[._-]+$/g, '')
    .slice(0, 32);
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
  const setupOrigin = getOwnerSetupOrigin(env);
  if (setupOrigin) origins.add(setupOrigin);
  if (env.NODE_ENV !== 'production') {
    origins.add('http://localhost:22930');
    origins.add('http://127.0.0.1:22930');
    origins.add('http://localhost:8080');
    origins.add('http://127.0.0.1:8080');
  }
  return [...origins];
}

export function createStaffAuth({pool, query, env = process.env}) {
  if (!pool || !query) return null;
  const secret = env.BETTER_AUTH_SECRET || env.SESSION_SECRET;
  if (!secret || secret.length < 32) return null;

  const baseURL =
    getOwnerSetupOrigin(env) ||
    (env.NODE_ENV !== 'production' ? 'http://127.0.0.1:8080' : undefined);
  const trustedOrigins = buildTrustedOrigins(env, baseURL);

  return betterAuth({
    database: pool,
    secret,
    basePath: '/api/auth',
    ...(baseURL ? {baseURL} : {}),
    trustedOrigins,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 15,
      maxPasswordLength: 200,
    },
    session: {
      expiresIn: 60 * 60 * 24, // 24 hours (NIST SP 800-63B-4 AAL2)
      updateAge: 60 * 60, // refresh hourly
    },
    databaseHooks: {
      user: {
        create: {
          before: async user => {
            const owners = await query(
              'select 1 from staff_users where is_owner and agency_key is null limit 1',
            );
            if (!owners.length) return {data: user};
            const email = String(user.email || '')
              .trim()
              .toLowerCase();
            const invited = await query(
              `select id from staff_users
               where lower(email) = $1 and auth_user_id is null and disabled_at is null
               limit 1`,
              [email],
            );
            if (!invited.length) {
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

            // Otherwise link to a pre-invited staff_users row matching this email.
            await query(
              `update staff_users
               set auth_user_id = $1
               where lower(email) = $2 and auth_user_id is null and disabled_at is null`,
              [user.id, email],
            );
          },
        },
      },
    },
  });
}

export function createBetterAuthExpressHandler(auth) {
  const handler = toNodeHandler(auth);
  return (req, res, next) => {
    Promise.resolve(handler(req, res)).catch(next);
  };
}

export async function resolveBetterAuthUser(auth, headers) {
  if (!auth) return null;
  try {
    const result = await auth.api.getSession({
      headers: fromNodeHeaders(headers),
    });
    return result?.user || null;
  } catch {
    return null;
  }
}
