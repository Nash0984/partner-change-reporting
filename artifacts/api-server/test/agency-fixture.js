import crypto from 'node:crypto';
import {createAgencyScopedQuery} from '../src/eligibility/agency-isolation.js';
import {PROGRAM_CATALOG} from '../src/eligibility/program-catalog.js';
import {SESSION_COOKIE} from '../src/partner-reporting/staff-accounts.js';
import {ensureSchema, resetDemo} from '../src/partner-reporting/store.js';

const sha256hex = text =>
  crypto.createHash('sha256').update(text).digest('hex');

export const DEFAULT_TEST_AGENCY = {
  agencyKey: 'test-agency',
  displayName: 'Test Benefits Agency',
  hostname: 'agency.example.test',
  jurisdictionCode: 'US',
  themeId: 'uswds',
};

export async function provisionTestAgency(q, options = {}) {
  const agencyKey = options.agencyKey || DEFAULT_TEST_AGENCY.agencyKey;
  const displayName = options.displayName || DEFAULT_TEST_AGENCY.displayName;
  const hostname = options.hostname || DEFAULT_TEST_AGENCY.hostname;
  const jurisdictionCode =
    options.jurisdictionCode || DEFAULT_TEST_AGENCY.jurisdictionCode;
  const themeId = options.themeId || DEFAULT_TEST_AGENCY.themeId;
  const enabledPrograms =
    options.enabledPrograms || PROGRAM_CATALOG.map(program => program.code);

  // current_date must follow UTC, as the tests' own dates do, whatever the time zone of the computer.
  await q("set time zone 'UTC'");
  await ensureSchema(q);
  await q(
    `insert into agency_tenants
       (agency_key, display_name, jurisdiction_code, enabled_programs, theme_id, status, created_by)
     values ($1, $2, $3, $4::text[], $5, 'active', 'test-fixture')
     on conflict (agency_key) do update set
       display_name = excluded.display_name,
       jurisdiction_code = excluded.jurisdiction_code,
       enabled_programs = excluded.enabled_programs,
       theme_id = excluded.theme_id,
       status = 'active',
       updated_at = now()`,
    [agencyKey, displayName, jurisdictionCode, enabledPrograms, themeId],
  );
  await q(
    `insert into agency_domains (hostname, agency_key, verification_token, verified_at, created_by)
     values ($1, $2, $3, now(), 'test-fixture')
     on conflict (hostname) do update set
       agency_key = excluded.agency_key,
       verified_at = now()`,
    [hostname, agencyKey, crypto.randomBytes(32).toString('base64url')],
  );

  const agencyQuery = createAgencyScopedQuery(q, agencyKey);
  if (options.seedDemo !== false) {
    await resetDemo(q, agencyQuery);
  }
  return {agencyKey, hostname, agencyQuery};
}

export async function provisionAgencyAdmin(
  q,
  {
    agencyKey = DEFAULT_TEST_AGENCY.agencyKey,
    username = 'owner',
    displayName = 'Agency Admin',
    email,
    password = 'river lantern copper meadow',
    programs = ['snap', 'medicaid'],
    isOwner = true,
  } = {},
) {
  const normalizedEmail = (
    email || `${username}@${agencyKey}.example.gov`
  ).toLowerCase();
  const rows = await q(
    `insert into staff_users
       (agency_key, username, display_name, email, role, password_hash, is_owner, must_change_password)
     values ($1, $2, $3, $4, 'admin', 'better-auth-managed', $5, false)
     returning id, username, display_name, email, role`,
    [agencyKey, username, displayName, normalizedEmail, isOwner],
  );
  const userId = rows[0].id;
  for (const program of programs) {
    await q(
      `insert into staff_program_assignments (agency_key, user_id, program)
       values ($1, $2, $3) on conflict do nothing`,
      [agencyKey, userId, program],
    );
  }
  return {userId, username, email: normalizedEmail, password};
}

export async function signInStaffForTest(
  agencyQuery,
  {agencyKey = DEFAULT_TEST_AGENCY.agencyKey, username = 'owner'} = {},
) {
  const rows = await agencyQuery(
    `select id, username, display_name, email, role, is_owner
     from staff_users
     where username = $1 and agency_key is not distinct from $2
       and disabled_at is null and locked_at is null`,
    [username, agencyKey],
  );
  if (!rows.length) {
    throw new Error(`Test staff user not found or disabled: ${username}`);
  }
  const row = rows[0];
  const token = crypto.randomBytes(32).toString('base64url');
  await agencyQuery(
    // second_factor_method marks this cookie session as having passed a second factor. No production code sets it.
    `insert into staff_sessions (token_hash, user_id, agency_key, second_factor_method)
     values ($1, $2, $3, 'test_fixture')`,
    [sha256hex(token), row.id, agencyKey],
  );
  const programs = (
    await agencyQuery(
      'select program from staff_program_assignments where user_id = $1 order by program',
      [row.id],
    )
  ).map(r => r.program);
  const cookie = `${SESSION_COOKIE}=${token}`;
  return {
    cookie,
    token,
    headers: {cookie},
    user: {
      username: row.username,
      displayName: row.display_name,
      email: row.email || null,
      role: row.role,
      isOwner: row.is_owner,
      mustChangePassword: false,
      programs,
      status: 'active',
    },
  };
}

export async function signInAgencyAdmin(
  agencyQuery,
  _env,
  {agencyKey = DEFAULT_TEST_AGENCY.agencyKey, username = 'owner'} = {},
) {
  return signInStaffForTest(agencyQuery, {agencyKey, username});
}
