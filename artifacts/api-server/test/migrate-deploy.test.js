import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {
  runDeployMigrations,
  shouldRunMigrationsAtStartup,
} from '../src/deploy-migrations.js';
import {createPgliteQuery} from './pglite-query.js';

test('deploy migrations apply every migration once to the configured database', async () => {
  const db = new PGlite();
  const urls = [];
  const createQuery = url => {
    urls.push(url);
    const query = createPgliteQuery(db);
    query.close = async () => {};
    return query;
  };
  const env = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://app@db.example/partners',
  };
  try {
    await runDeployMigrations({env, createQuery});
    const first = (
      await db.query('select count(*)::int as n from schema_migrations')
    ).rows[0].n;
    assert.ok(first > 0);
    await runDeployMigrations({env, createQuery});
    const second = (
      await db.query('select count(*)::int as n from schema_migrations')
    ).rows[0].n;
    assert.equal(second, first);
    assert.deepEqual(urls, [env.DATABASE_URL, env.DATABASE_URL]);
  } finally {
    await db.close();
  }
});

test('deploy migrations refuse to run without a configured database', async () => {
  await assert.rejects(
    runDeployMigrations({
      env: {NODE_ENV: 'production'},
      createQuery: () => assert.fail('must not connect'),
    }),
    /No database is configured/,
  );
});

test('the server migrates itself only when the deployment asks for it', () => {
  assert.equal(shouldRunMigrationsAtStartup({}), false);
  assert.equal(
    shouldRunMigrationsAtStartup({RUN_MIGRATIONS_AT_STARTUP: 'false'}),
    false,
  );
  assert.equal(
    shouldRunMigrationsAtStartup({RUN_MIGRATIONS_AT_STARTUP: 'true'}),
    true,
  );
});

function lockRecordingQuery(run) {
  const events = [];
  const query = async text => run(text, events);
  query.tx = async () => {
    events.push('migrate');
    return [];
  };
  query.close = async () => events.push('close');
  query.pool = {
    connect: async () => ({
      query: async text => {
        events.push(text.match(/pg_advisory_\w+/)[0]);
        return {rows: []};
      },
      release: error => events.push(error ? 'discard' : 'release'),
    }),
  };
  return {events, createQuery: () => query};
}

const env = {DATABASE_URL: 'postgres://app@db.example/partners'};

test('deploy migrations hold a database lock so two starting services take turns', async () => {
  const {events, createQuery} = lockRecordingQuery(async text =>
    text.includes('jsonb_agg') ? [{migrations: []}] : [],
  );
  await runDeployMigrations({env, createQuery});
  assert.equal(events[0], 'pg_advisory_lock');
  assert.deepEqual(events.slice(-3), [
    'pg_advisory_unlock',
    'release',
    'close',
  ]);
  assert.ok(events.includes('migrate'));
});

test('a failed deploy migration drops the connection that holds the lock', async () => {
  const {events, createQuery} = lockRecordingQuery(async () => {
    throw new Error('database went away');
  });
  await assert.rejects(
    runDeployMigrations({env, createQuery}),
    /database went away/,
  );
  assert.deepEqual(events, ['pg_advisory_lock', 'discard', 'close']);
});
