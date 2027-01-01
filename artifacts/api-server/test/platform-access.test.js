// A managed database such as Cloud SQL gives its users no BYPASSRLS. Row-level security is forced on the agency
// tables, so the application's own login reaches every row through the agency_platform_control role instead, and
// an agency-scoped query still sees only its own agency.
import {test, before} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {ensureSchema} from '../src/partner-reporting/store.js';
import {
  createAgencyScopedQuery,
  isAgencyTenancySchemaReady,
} from '../src/eligibility/agency-isolation.js';

let q;

before(async () => {
  const pg = new PGlite();
  q = async (text, params = []) => (await pg.query(text, params)).rows;
  q.tx = statements =>
    pg.transaction(async tx => {
      const out = [];
      for (const [text, params] of statements)
        out.push((await tx.query(text, params)).rows);
      return out;
    });
  await q('create role app_login login nosuperuser createrole nobypassrls');
  await q('grant create, usage on schema public to app_login');
  await q('grant create on database postgres to app_login');
  await q('set role app_login');
  await ensureSchema(q);
});

test('the application login reads and writes every agency without bypassing row security', async () => {
  const [role] = await q(
    'select rolsuper, rolbypassrls from pg_roles where rolname = current_user',
  );
  assert.deepEqual(role, {rolsuper: false, rolbypassrls: false});
  await q(
    `insert into agency_tenants (agency_key, display_name, jurisdiction_code, enabled_programs, theme_id, status, created_by)
     values ('one', 'One', 'US', array['SNAP'], 'uswds', 'active', 'test'),
            ('two', 'Two', 'US', array['SNAP'], 'uswds', 'active', 'test')`,
  );
  await q(
    `insert into audit_log (actor, action)
     values ('system', 'PLATFORM')`,
  );
  await q(
    "insert into audit_log (agency_key, actor, action) values ('one', 'system', 'ONE'), ('two', 'system', 'TWO')",
  );
  assert.equal((await q('select count(*)::int as n from audit_log'))[0].n, 3);
  assert.equal(
    await isAgencyTenancySchemaReady(q, {requirePlatformAccess: true}),
    true,
  );
});

test('an agency-scoped query still sees and writes only its own agency', async () => {
  const one = createAgencyScopedQuery(q, 'one');
  const seen = await one('select action from audit_log');
  assert.deepEqual(
    seen.map(row => row.action),
    ['ONE'],
  );
  await assert.rejects(
    one(
      "insert into audit_log (agency_key, actor, action) values ('two', 'system', 'CROSS')",
    ),
    /row-level security/,
  );
});

test('every table with forced row security admits the platform role, and the agency role is not in it', async () => {
  const missing = await q(
    `select relation.relname from pg_class relation
     where relation.relforcerowsecurity and relation.relnamespace = 'public'::regnamespace
       and not exists (
         select 1 from pg_policies policy
         where policy.schemaname = 'public' and policy.tablename = relation.relname
           and 'agency_platform_control' = any (policy.roles))`,
  );
  assert.deepEqual(missing, []);
  const [member] = await q(
    "select pg_has_role('agency_tenant_runtime', 'agency_platform_control', 'member') as inside",
  );
  assert.equal(member.inside, false);
});
