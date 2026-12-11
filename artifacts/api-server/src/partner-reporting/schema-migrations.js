import crypto from 'node:crypto';
import { INITIAL_SCHEMA } from './database-schema.js';
import { NOTICES_SCHEMA } from './notices.js';
import { ELIGIBILITY_SCHEMA } from '../eligibility/ex-parte-engine.js';
import {
  PUBLIC_APPLICATIONS_SCHEMA,
  PUBLIC_APPLICATIONS_WORKFLOW_SCHEMA,
} from '../eligibility/public-applications.js';
import { VITA_EFILE_SCHEMA, VITA_SCHEMA } from '../eligibility/vita-workflow.js';
import { POLICY_PACKAGE_SCHEMA } from '../eligibility/policy-rules.js';
import { SHARED_RULE_RELEASES_SCHEMA } from '../eligibility/shared-rule-schema.js';
import { NOTICE_WEBHOOK_SCHEMA } from './notice-webhooks.js';
import { CASE_CORRESPONDENCE_SCHEMA } from './case-correspondence.js';

const MIGRATIONS = [
  { id: '0001_initial_schema', statements: INITIAL_SCHEMA },
  { id: '0002_reporting_and_notices', statements: NOTICES_SCHEMA },
  {
    id: '0003_eligibility_and_vita_schemas',
    statements: [...ELIGIBILITY_SCHEMA, ...PUBLIC_APPLICATIONS_SCHEMA, ...VITA_SCHEMA],
  },
  { id: '0004_policy_rule_packages', statements: POLICY_PACKAGE_SCHEMA },
  { id: '0005_public_application_workflow', statements: PUBLIC_APPLICATIONS_WORKFLOW_SCHEMA },
  { id: '0006_notice_delivery_webhooks', statements: NOTICE_WEBHOOK_SCHEMA },
  { id: '0007_case_correspondence', statements: CASE_CORRESPONDENCE_SCHEMA },
  {
    id: '0008_remove_resend_delivery_records',
    statements: [
      `delete from notice_delivery_events where provider = 'resend'`,
      `delete from notice_deliveries where provider = 'resend'`,
      `alter table notice_delivery_events drop constraint if exists notice_delivery_events_provider_check`,
      `alter table notice_delivery_events add constraint notice_delivery_events_provider_check
         check (provider in ('telnyx','lob'))`,
      `alter table notice_deliveries drop constraint if exists notice_deliveries_provider_check`,
      `alter table notice_deliveries add constraint notice_deliveries_provider_check
         check (provider in ('telnyx','lob'))`,
    ],
  },
  { id: '0009_vita_efile_payloads_and_transmissions', statements: VITA_EFILE_SCHEMA },
  { id: '0010_shared_rule_releases', statements: SHARED_RULE_RELEASES_SCHEMA },
];

const migrationChecksum = (statements) =>
  crypto.createHash('sha256').update(JSON.stringify(statements)).digest('hex');

export async function migrateSchema(q) {
  if (typeof q !== 'function') {
    throw new TypeError('Schema migrations require a database query function.');
  }
  if (typeof q.tx !== 'function') {
    throw new TypeError('Schema migrations require transaction support.');
  }

  await q(`create table if not exists schema_migrations (
    migration_id text primary key,
    checksum text not null,
    applied_at timestamptz not null default now()
  )`);

  const known = new Map(MIGRATIONS.map((migration) => [migration.id, migration]));
  const appliedRows = await q(
    `select coalesce(
       jsonb_agg(jsonb_build_object('migration_id', migration_id, 'checksum', checksum) order by migration_id),
       '[]'::jsonb
     ) as migrations
     from schema_migrations`,
  );
  const applied = appliedRows[0].migrations;

  for (const record of applied) {
    const migration = known.get(record.migration_id);
    if (!migration) {
      throw new Error(`Database contains an unknown schema migration: ${record.migration_id}`);
    }
    if (record.checksum !== migrationChecksum(migration.statements)) {
      throw new Error(`Schema migration ${record.migration_id} changed after application. Add a new migration instead.`);
    }
  }

  const appliedIds = new Set(applied.map((record) => record.migration_id));
  const pending = MIGRATIONS.filter((migration) => !appliedIds.has(migration.id));

  for (const migration of pending) {
    const checksum = migrationChecksum(migration.statements);
    const statements = [
      ...migration.statements.map((statement) => [statement, []]),
      [
        `insert into schema_migrations (migration_id, checksum)
         values ($1, $2)`,
        [migration.id, checksum],
      ],
    ];
    try {
      await q.tx(statements);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown database error.';
      throw new Error(`Migration ${migration.id} failed and was rolled back: ${reason}`);
    }
  }

  return { applied: pending.map((migration) => migration.id), current: MIGRATIONS.at(-1)?.id ?? null };
}
