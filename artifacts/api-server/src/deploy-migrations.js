import {resolveDatabaseUrl} from './database-url.js';
import {createPgQuery} from './pg-client.js';
import {migrateSchema} from './partner-reporting/schema-migrations.js';

// Any fixed number works, as long as every copy of this service uses the same one.
const MIGRATION_LOCK_ID = 7202612250;

// Production on Railway migrates in its pre-deploy step. The copy on Render's free plan has no such step, so the server
// migrates itself there.
export function shouldRunMigrationsAtStartup(env = process.env) {
  return env?.RUN_MIGRATIONS_AT_STARTUP === 'true';
}

// Two copies of the service can start at once during a deploy. The second waits here until the first is done, then
// finds nothing left to apply. Closing the connection also frees the lock, so a crash cannot leave it held.
async function withMigrationLock(pool, migrate) {
  if (!pool) return migrate();
  const client = await pool.connect();
  let failure;
  try {
    await client.query('select pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    return await migrate();
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (!failure) {
      await client
        .query('select pg_advisory_unlock($1)', [MIGRATION_LOCK_ID])
        .catch(error => {
          failure = error;
        });
    }
    client.release(failure);
  }
}

export async function runDeployMigrations({
  env = process.env,
  createQuery = createPgQuery,
} = {}) {
  const databaseUrl = resolveDatabaseUrl(env);
  if (!databaseUrl) {
    throw new Error('No database is configured for this deployment.');
  }
  const query = createQuery(databaseUrl);
  try {
    return await withMigrationLock(query.pool, () => migrateSchema(query));
  } finally {
    await query.close?.();
  }
}
