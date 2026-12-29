export const PRODUCT_BRANDING_SCHEMA = [
  `alter table platform_health_settings
     add column if not exists jawn_wordmark_enabled boolean not null default true`,
];

export async function getJawnWordmarkEnabled(q) {
  let rows;
  try {
    rows = await q(
      `select jawn_wordmark_enabled
       from platform_health_settings
       where id = 1`,
    );
  } catch (error) {
    if (error?.code === '42703')
      return {jawnWordmarkEnabled: true, productBrandingReady: false};
    throw error;
  }
  if (!rows.length) throw new Error('Platform branding settings are missing.');
  return {
    jawnWordmarkEnabled: rows[0].jawn_wordmark_enabled,
    productBrandingReady: true,
  };
}

export async function setJawnWordmarkEnabled(q, staff, enabled) {
  if (typeof enabled !== 'boolean')
    throw new TypeError('The JAWN wordmark setting must be a boolean.');

  const rows = await q(
    `with previous as (
       select jawn_wordmark_enabled as old_value
       from platform_health_settings
       where id = 1
       for update
     ),
     changed as (
       update platform_health_settings settings
          set jawn_wordmark_enabled = $1,
              updated_by = $2,
              updated_at = now()
         from previous
        where settings.id = 1
          and previous.old_value is distinct from $1
        returning previous.old_value, settings.jawn_wordmark_enabled
     ),
     logged as (
       insert into audit_log (actor, action, detail)
       select $2, $3, jsonb_build_object(
         'oldValue', old_value,
         'newValue', jawn_wordmark_enabled,
         'changedByUserId', $4::int,
         'changedByUsername', $5::text
       )
       from changed
       returning 1
     )
     select coalesce(
       (select jawn_wordmark_enabled from changed),
       settings.jawn_wordmark_enabled
     ) as "jawnWordmarkEnabled"
     from platform_health_settings settings
     where settings.id = 1`,
    [
      enabled,
      `platform-user:${staff.id}`,
      'PLATFORM_JAWN_WORDMARK_CHANGED',
      staff.id,
      staff.username,
    ],
  );
  if (!rows.length) throw new Error('Platform branding settings are missing.');
  return rows[0].jawnWordmarkEnabled;
}
