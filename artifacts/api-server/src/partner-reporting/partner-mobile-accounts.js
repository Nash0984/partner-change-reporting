import {hasActiveConsent} from './person-consent.js';
import {
  resolveBetterAuthUser,
  revokeCurrentBetterAuthSession,
  sendStaffInvite,
} from './better-auth.js';
import {isStorableText} from './rules.js';

// Kept verbatim for migration 0017 checksum stability.
export const PARTNER_MOBILE_ACCOUNT_SCHEMA = [
  `create unique index if not exists partners_agency_id_unique
     on partners (agency_key, id)`,
  `create table if not exists partner_users (
     id serial primary key,
     agency_key text not null default nullif(current_setting('app.agency_key', true), '')
       references agency_tenants(agency_key) on delete restrict,
     partner_id int not null,
     username text not null,
     display_name text not null,
     password_hash text not null,
     must_change_password boolean not null default true,
     password_set_at timestamptz not null default now(),
     failed_sign_ins int not null default 0,
     locked_at timestamptz,
     disabled_at timestamptz,
     created_at timestamptz not null default now(),
     unique (agency_key, id),
     foreign key (agency_key, partner_id)
       references partners(agency_key, id) on delete cascade,
     check (username ~ '^[a-z0-9][a-z0-9._-]{2,31}$'),
     check (char_length(display_name) between 1 and 100),
     check (failed_sign_ins >= 0)
   )`,
  `create unique index if not exists partner_users_agency_username_unique
     on partner_users (agency_key, username)`,
  `create table if not exists partner_sessions (
     token_hash text primary key,
     agency_key text not null default nullif(current_setting('app.agency_key', true), '')
       references agency_tenants(agency_key) on delete restrict,
     user_id int not null,
     created_at timestamptz not null default now(),
     last_seen_at timestamptz not null default now(),
     foreign key (agency_key, user_id)
       references partner_users(agency_key, id) on delete cascade
   )`,
  'create index if not exists partner_sessions_agency_user on partner_sessions (agency_key, user_id)',
  'alter table partner_users enable row level security',
  'alter table partner_users force row level security',
  'drop policy if exists partner_users_agency_isolation on partner_users',
  `create policy partner_users_agency_isolation on partner_users
     using (agency_key = nullif(current_setting('app.agency_key', true), ''))
     with check (agency_key = nullif(current_setting('app.agency_key', true), ''))`,
  'alter table partner_sessions enable row level security',
  'alter table partner_sessions force row level security',
  'drop policy if exists partner_sessions_agency_isolation on partner_sessions',
  `create policy partner_sessions_agency_isolation on partner_sessions
     using (agency_key = nullif(current_setting('app.agency_key', true), ''))
     with check (agency_key = nullif(current_setting('app.agency_key', true), ''))`,
  'grant select, insert, update, delete on partner_users, partner_sessions to agency_tenant_runtime',
  'grant usage, select on sequence partner_users_id_seq to agency_tenant_runtime',
];

export const PARTNER_BETTER_AUTH_SCHEMA = [
  'alter table partner_users add column if not exists auth_user_id text unique references "user"(id) on delete set null',
  'alter table partner_users add column if not exists email text',
  `create unique index if not exists partner_users_agency_email_unique
     on partner_users (agency_key, lower(email)) where email is not null`,
  'drop table if exists partner_sessions',
];

// A report that someone typed in their partner account names that account. It has no key and no signature.
export const PARTNER_TYPED_REPORTS_SCHEMA = [
  'alter table submissions add column if not exists partner_user_id int',
  `alter table submissions add constraint submissions_partner_user_fkey
     foreign key (agency_key, partner_user_id) references partner_users(agency_key, id)`,
];

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

async function runAll(q, statements) {
  if (q.tx) return q.tx(statements);
  const output = [];
  for (const [text, params] of statements) output.push(await q(text, params));
  return output;
}

const auditStatement = (actor, action, detail = {}) => [
  'insert into audit_log (actor, action, detail) values ($1, $2, $3::jsonb)',
  [actor, action, JSON.stringify(detail)],
];

const json = (status, body, headers) =>
  headers ? {status, body, headers} : {status, body};

function publicUser(row) {
  return {
    username: row.username,
    displayName: row.display_name,
    email: row.email || null,
    partnerId: row.partner_id,
    organization: row.partner_name,
    status: row.disabled_at
      ? 'turned off'
      : row.locked_at
        ? 'locked'
        : 'active',
  };
}

export async function listPartnerUsers(q, partnerId) {
  const rows = await q(
    `select id, username, display_name, email, locked_at, disabled_at, created_at
     from partner_users where partner_id = $1 order by username`,
    [partnerId],
  );
  return json(200, {
    success: true,
    users: rows.map(row => ({
      username: row.username,
      displayName: row.display_name,
      email: row.email || null,
      status: row.disabled_at
        ? 'turned off'
        : row.locked_at
          ? 'locked'
          : 'active',
      createdAt: row.created_at,
    })),
  });
}

export async function createPartnerUser(
  q,
  req,
  staff,
  partnerId,
  betterAuth = null,
) {
  const body = req.body || {};
  const username =
    typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const displayName =
    typeof body.displayName === 'string' ? body.displayName.trim() : '';
  const email =
    typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!USERNAME.test(username))
    return json(422, {
      success: false,
      error:
        'Use a username of 3 to 32 lowercase letters, digits, dots, dashes or underscores.',
    });
  if (
    !isStorableText(displayName) ||
    displayName.length < 1 ||
    displayName.length > 100
  )
    return json(422, {
      success: false,
      error: 'Enter a display name of 1 to 100 characters.',
    });
  if (!EMAIL.test(email) || email.length > 254)
    return json(422, {
      success: false,
      error: 'Enter a valid email address so we can send a sign-in link.',
    });

  const partner = await q('select id, name from partners where id = $1', [
    partnerId,
  ]);
  if (!partner.length)
    return json(404, {success: false, error: 'No partner with that id.'});

  try {
    const [rows] = await runAll(q, [
      [
        `insert into partner_users
           (partner_id, username, display_name, email, password_hash, must_change_password)
         values ($1, $2, $3, $4, 'better-auth-managed', false)
         returning username, display_name, email, partner_id, locked_at, disabled_at`,
        [partnerId, username, displayName, email],
      ],
      auditStatement(`staff:${staff.username}`, 'PARTNER_USER_CREATED', {
        partnerId,
        username,
        email,
      }),
    ]);
    const inviteSent = await sendStaffInvite(betterAuth, {
      email,
      displayName,
      headers: req.headers,
      callbackURL: '/partner',
    });
    return json(201, {
      success: true,
      user: {...publicUser({...rows[0], partner_name: partner[0].name})},
      inviteSent,
      note: inviteSent
        ? `Sent a one-time sign-in link to ${email}.`
        : `${displayName} can now register or sign in with ${email}.`,
    });
  } catch (error) {
    if (error?.code === '23505')
      return json(409, {
        success: false,
        error: 'That username or email is already in use for this agency.',
      });
    throw error;
  }
}

export async function setPartnerUserStatus(q, req, staff, partnerId, username) {
  const body = req.body || {};
  if (typeof body.active !== 'boolean')
    return json(422, {success: false, error: 'Send active as true or false.'});
  const rows = await q(
    `select id, username, display_name, email, partner_id, auth_user_id,
            locked_at, disabled_at
     from partner_users where partner_id = $1 and username = $2`,
    [partnerId, username],
  );
  const row = rows[0];
  if (!row)
    return json(404, {
      success: false,
      error: 'No partner account has that username.',
    });
  if (body.active && !row.disabled_at && !row.locked_at)
    return json(409, {
      success: false,
      error: 'This account is already active.',
    });

  const partner = await q('select name from partners where id = $1', [
    partnerId,
  ]);
  const partnerName = partner[0]?.name;

  if (!body.active) {
    const statements = [
      ['update partner_users set disabled_at = now() where id = $1', [row.id]],
      ...(row.auth_user_id
        ? [['delete from "session" where "userId" = $1', [row.auth_user_id]]]
        : []),
      auditStatement(`staff:${staff.username}`, 'PARTNER_USER_TURNED_OFF', {
        partnerId,
        username,
      }),
    ];
    await runAll(q, statements);
    return json(200, {
      success: true,
      user: {
        ...publicUser({
          ...row,
          partner_name: partnerName,
          disabled_at: new Date(),
        }),
      },
    });
  }

  const [updatedRows] = await runAll(q, [
    [
      `update partner_users
       set disabled_at = null, locked_at = null, failed_sign_ins = 0
       where id = $1
       returning username, display_name, email, partner_id, locked_at, disabled_at`,
      [row.id],
    ],
    auditStatement(`staff:${staff.username}`, 'PARTNER_USER_TURNED_ON', {
      partnerId,
      username,
    }),
  ]);
  const updated = updatedRows[0];
  return json(200, {
    success: true,
    user: {...publicUser({...updated, partner_name: partnerName})},
    note: `${updated.display_name} can sign in again with ${updated.email || 'their invited email'}.`,
  });
}

export async function currentPartnerUser(q, req, betterAuth) {
  const authUser = await resolveBetterAuthUser(betterAuth, req.headers);
  if (!authUser?.id) return null;

  let rows = await q(
    `select u.id, u.username, u.display_name, u.email, u.partner_id,
            u.auth_user_id, u.locked_at, u.disabled_at, p.name as partner_name
     from partner_users u join partners p on p.id = u.partner_id
     where u.auth_user_id = $1
       and u.disabled_at is null and u.locked_at is null
     limit 1`,
    [authUser.id],
  );
  if (!rows.length && authUser.email) {
    const email = String(authUser.email).trim().toLowerCase();
    rows = await q(
      `select u.id, u.username, u.display_name, u.email, u.partner_id,
              u.auth_user_id, u.locked_at, u.disabled_at, p.name as partner_name
       from partner_users u join partners p on p.id = u.partner_id
       where lower(u.email) = $1 and u.auth_user_id is null
         and u.disabled_at is null and u.locked_at is null
       limit 1`,
      [email],
    );
    if (rows.length) {
      await q('update partner_users set auth_user_id = $1 where id = $2', [
        authUser.id,
        rows[0].id,
      ]);
      rows[0] = {...rows[0], auth_user_id: authUser.id};
    }
  }
  return rows[0] || null;
}

async function signOut(q, req, user, betterAuth) {
  await revokeCurrentBetterAuthSession(betterAuth, req.headers);
  await runAll(q, [
    auditStatement(
      `partner-user:${user.partner_id}:${user.username}`,
      'PARTNER_USER_SIGNED_OUT',
      {ip: req.ip},
    ),
  ]);
  return json(200, {success: true});
}

async function listSubmissions(q, req, user) {
  const caseId = req.query?.caseId;
  if (
    typeof caseId !== 'string' ||
    !isStorableText(caseId.trim()) ||
    caseId.trim().length < 1 ||
    caseId.trim().length > 100
  )
    return json(422, {
      success: false,
      error: 'Enter a valid case number of 1 to 100 characters.',
    });
  const cleanCaseId = caseId.trim();
  const partner = (
    await q('select id, name, dsa_active, status from partners where id = $1', [
      user.partner_id,
    ])
  )[0];
  if (!partner)
    return json(403, {
      success: false,
      error: 'Your organization is not available. Contact the agency.',
    });
  if (!partner.dsa_active)
    return json(403, {
      success: false,
      code: 'DSA_REQUIRED',
      error: 'Your organization needs an active data sharing agreement.',
    });
  if (partner.status !== 'approved')
    return json(403, {
      success: false,
      code:
        partner.status === 'suspended'
          ? 'PARTNER_SUSPENDED'
          : 'PARTNER_NOT_APPROVED',
      error:
        partner.status === 'suspended'
          ? 'Your organization is suspended. Contact the agency.'
          : 'Your organization is not approved yet. Contact the agency.',
    });
  if (!(await hasActiveConsent(q, cleanCaseId, user.partner_id)))
    return json(403, {
      success: false,
      code: 'CONSENT_REQUIRED',
      error:
        'The person on this case has not given active consent to your organization. Ask the agency for help.',
    });

  const rows = await q(
    `select id, report_id, kind, status, created_at, reviewed_at
     from submissions
     where partner_id = $1 and case_id = $2
     order by created_at desc, id desc limit 50`,
    [user.partner_id, cleanCaseId],
  );
  return json(200, {
    success: true,
    clientCaseId: cleanCaseId,
    organization: partner.name,
    reports: rows.map(row => ({
      id: `S-${row.id}`,
      reportId: row.report_id,
      kind: row.kind,
      status: row.status,
      receivedAt: row.created_at,
      reviewedAt: row.reviewed_at,
    })),
  });
}

export async function partnerMobileRoutes(q, req, betterAuth = null) {
  const {method, path} = req;
  if (!path.startsWith('/v1/partner/mobile/')) return null;

  const user = await currentPartnerUser(q, req, betterAuth);
  if (!user)
    return json(401, {
      success: false,
      error: 'Sign in to continue.',
    });
  if (method === 'GET' && path === '/v1/partner/mobile/session')
    return json(200, {success: true, user: publicUser(user)});
  if (method === 'POST' && path === '/v1/partner/mobile/sign-out')
    return signOut(q, req, user, betterAuth);
  if (method === 'GET' && path === '/v1/partner/mobile/submissions')
    return listSubmissions(q, req, user);
  return json(404, {
    success: false,
    error: `No route for ${method} ${path}. See /openapi.json.`,
  });
}
