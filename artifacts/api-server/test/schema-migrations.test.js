import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { migrateSchema } from '../src/partner-reporting/schema-migrations.js';

const APPLIED_MIGRATIONS = [
  ['0001_initial_schema', 'c46e752c5e964c963be1275ce9e25ede38dac31a679b67cc75433d35146ee60a'],
  ['0002_reporting_and_notices', '35cdde1c725edc0916d235b2e788635f78c5f474eb3867a37a392a1b33f50ded'],
  ['0003_eligibility_and_vita_schemas', 'cb41775e8e20904a50d59972e4d49a8619f2e6deeddca740f999e98d2fd43e68'],
  ['0004_policy_rule_packages', 'a38279bff37919daeb9364d2803465d76769345e4e554552e5ba7123edf20f95'],
];

test('keeps applied migration checksums stable and adds the resident application schema safely', async () => {
  const pg = new PGlite();
  const q = async (text, params = []) => (await pg.query(text, params)).rows;

  try {
    await q(`create table schema_migrations (
      migration_id text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    )`);
    await q(`create table benefit_applications (
      id serial primary key,
      case_id text not null,
      application_kind text not null check (application_kind in ('multi_benefit', 'single_program')),
      selected_programs jsonb not null,
      jurisdiction_code text not null,
      applicant_name text not null,
      preferred_contact_method text not null check (preferred_contact_method in ('email', 'phone', 'mail', 'none')),
      contact_value text,
      household_snapshot jsonb not null,
      screening_results jsonb not null,
      attestation_signed_by text not null,
      attested_at timestamptz not null default now(),
      status text not null default 'submitted' check (status in ('submitted', 'in_review', 'approved', 'returned')),
      created_at timestamptz not null default now()
    )`);
    await q(
      `insert into benefit_applications (
        case_id, application_kind, selected_programs, jurisdiction_code,
        applicant_name, preferred_contact_method, household_snapshot,
        screening_results, attestation_signed_by
      ) values ($1, $2, $3::jsonb, $4, $5, $6, $7::jsonb, $8::jsonb, $9)`,
      ['CASE-1', 'single_program', '["SNAP"]', 'US', 'Resident', 'none', '{}', '[]', 'Resident'],
    );
    for (const [migrationId, checksum] of APPLIED_MIGRATIONS) {
      await q('insert into schema_migrations (migration_id, checksum) values ($1, $2)', [migrationId, checksum]);
    }

    const result = await migrateSchema(q);
    assert.deepEqual(result, {
      applied: ['0005_public_application_workflow'],
      current: '0005_public_application_workflow',
    });

    const columns = await q(
      `select column_name, is_nullable
       from information_schema.columns
       where table_schema = 'public' and table_name = 'benefit_applications'`,
    );
    const byName = new Map(columns.map((column) => [column.column_name, column.is_nullable]));
    assert.equal(byName.get('applicant_name'), 'YES');
    assert.equal(byName.get('attestation_signed_by'), 'YES');
    for (const column of [
      'draft_token_hash',
      'resident_case_id',
      'rights_acknowledged',
      'expedited_snap_eligible',
      'filing_date',
      'updated_at',
      'submitted_at',
      'reviewed_at',
      'reviewed_by',
      'review_notes',
    ]) {
      assert.ok(byName.has(column), `missing column ${column}`);
    }

    const statusConstraint = await q(
      `select pg_get_constraintdef(oid) as definition
       from pg_constraint
       where conrelid = 'public.benefit_applications'::regclass
         and conname = 'benefit_applications_status_check'`,
    );
    assert.match(statusConstraint[0].definition, /draft/);
    assert.match(statusConstraint[0].definition, /returned/);

    const preserved = await q(
      `select case_id, applicant_name, status, rights_acknowledged, expedited_snap_eligible
       from benefit_applications where case_id = 'CASE-1'`,
    );
    assert.deepEqual(preserved, [{
      case_id: 'CASE-1',
      applicant_name: 'Resident',
      status: 'submitted',
      rights_acknowledged: false,
      expedited_snap_eligible: false,
    }]);

    const workflowIndex = await q(
      `select indexname from pg_indexes
       where schemaname = 'public' and tablename = 'benefit_applications'
         and indexname = 'benefit_applications_resident_case'`,
    );
    assert.equal(workflowIndex.length, 1);

    const migrationRows = await q(
      'select migration_id from schema_migrations order by migration_id',
    );
    assert.deepEqual(
      migrationRows.map((row) => row.migration_id),
      [...APPLIED_MIGRATIONS.map(([migrationId]) => migrationId), '0005_public_application_workflow'],
    );
  } finally {
    await pg.close();
  }
});
