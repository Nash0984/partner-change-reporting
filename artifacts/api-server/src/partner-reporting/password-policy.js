// The minimum password length, an owner-editable setting.
//
// Owner decision, December 19, 2026: the minimum is 8 in every JAWN product and the platform owner can change it.
// The value lives in platform_health_settings.password_minimum_length (migration 0025). The server reads it at
// every password check, so a change applies to the next new or changed password without a restart. Sign-in never
// checks length, so a change cannot lock out an existing account.
//
// The floor of 6 is fixed in code and enforced on the server. Better Auth reads its own minPasswordLength once,
// when the auth instance is created, so that static value is the floor and the live value is checked in a
// before hook (better-auth.js).
export const PASSWORD_LENGTH_FLOOR = 6;
export const PASSWORD_LENGTH_CEILING = 64;
export const DEFAULT_PASSWORD_MINIMUM_LENGTH = 8;

// Migration 0025. Nothing applies it at startup; the owner approves and runs it, then restarts the services.
export const PASSWORD_MINIMUM_LENGTH_SCHEMA = [
  `alter table platform_health_settings
     add column if not exists password_minimum_length integer not null default ${DEFAULT_PASSWORD_MINIMUM_LENGTH}`,
  'alter table platform_health_settings add column if not exists password_minimum_length_updated_by text',
  'alter table platform_health_settings add column if not exists password_minimum_length_updated_at timestamptz',
  'alter table platform_health_settings drop constraint if exists platform_health_settings_password_minimum_length_check',
  `alter table platform_health_settings
     add constraint platform_health_settings_password_minimum_length_check
     check (password_minimum_length between ${PASSWORD_LENGTH_FLOOR} and ${PASSWORD_LENGTH_CEILING})`,
];

export const PASSWORD_POLICY_ACTION =
  'PLATFORM_PASSWORD_MINIMUM_LENGTH_CHANGED';

// Same measure as passwordProblems in staff-accounts.js: characters after Unicode NFKC.
export const passwordLength = password =>
  Array.from(String(password).normalize('NFKC')).length;

export const isValidMinimumLength = value =>
  Number.isInteger(value) &&
  value >= PASSWORD_LENGTH_FLOOR &&
  value <= PASSWORD_LENGTH_CEILING;

// A stored or supplied value forced into the allowed range. Anything that is not a whole number gives the default.
export function clampMinimumLength(value) {
  const number = Number(value);
  if (!Number.isInteger(number)) return DEFAULT_PASSWORD_MINIMUM_LENGTH;
  return Math.min(
    PASSWORD_LENGTH_CEILING,
    Math.max(PASSWORD_LENGTH_FLOOR, number),
  );
}

// Postgres codes for a column or table that migration 0025 has not created yet.
const NOT_MIGRATED_CODES = new Set(['42703', '42P01']);

// The live minimum. Before migration 0025 is applied the column does not exist and the default of 8 applies.
export async function getPasswordMinimumLength(q) {
  try {
    const rows = await q(
      'select password_minimum_length from platform_health_settings where id = 1',
    );
    if (!rows.length) return DEFAULT_PASSWORD_MINIMUM_LENGTH;
    return clampMinimumLength(rows[0].password_minimum_length);
  } catch (error) {
    if (NOT_MIGRATED_CODES.has(error?.code))
      return DEFAULT_PASSWORD_MINIMUM_LENGTH;
    throw error;
  }
}

export async function getPasswordPolicy(q) {
  const minimumLength = await getPasswordMinimumLength(q);
  return {
    minimumLength,
    floor: PASSWORD_LENGTH_FLOOR,
    ceiling: PASSWORD_LENGTH_CEILING,
    default: DEFAULT_PASSWORD_MINIMUM_LENGTH,
  };
}

// Only the platform owner: the owner of the platform itself, not the owner of one agency.
export const isPlatformOwner = staff =>
  staff?.is_owner === true && !staff.agency_key;

// Sets the minimum and writes the audit entry in one statement, so a change never exists without its entry and
// two owners saving at once each record the value they replaced. Returns null when the value is unchanged.
export async function setPasswordMinimumLength(q, staff, minimumLength) {
  if (!isValidMinimumLength(minimumLength))
    throw new RangeError(
      `The minimum password length must be a whole number from ${PASSWORD_LENGTH_FLOOR} to ${PASSWORD_LENGTH_CEILING}.`,
    );
  const rows = await q(
    `with old as (
       select password_minimum_length as old_value from platform_health_settings
       where id = 1 for update
     ),
     changed as (
       update platform_health_settings s
          set password_minimum_length = $1,
              password_minimum_length_updated_by = $2,
              password_minimum_length_updated_at = now()
         from old
        where s.id = 1 and old.old_value is distinct from $1
        returning old.old_value as old_value, s.password_minimum_length as new_value
     ),
     logged as (
       insert into audit_log (actor, action, detail)
       select $2, $3, jsonb_build_object(
         'oldValue', old_value, 'newValue', new_value,
         'changedByUserId', $4::int, 'changedByUsername', $5::text)
       from changed
       returning 1
     )
     select old_value, new_value from changed`,
    [
      minimumLength,
      `platform-user:${staff.id}`,
      PASSWORD_POLICY_ACTION,
      staff.id,
      staff.username,
    ],
  );
  return rows.length
    ? {oldValue: rows[0].old_value, newValue: rows[0].new_value}
    : null;
}
