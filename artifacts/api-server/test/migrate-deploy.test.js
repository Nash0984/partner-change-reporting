import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {runDeployMigrations} from '../src/migrate-deploy.mjs';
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
