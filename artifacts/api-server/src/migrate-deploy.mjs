// Applies the versioned schema migrations to the database this deployment uses.
// Railway runs it as the pre-deploy command, so a new release never starts on an older schema.
// Each migration is applied once, inside a transaction, and checked against its stored checksum.
import {pathToFileURL} from 'node:url';
import {resolveDatabaseUrl} from './database-url.js';
import {createPgQuery} from './pg-client.js';
import {migrateSchema} from './partner-reporting/schema-migrations.js';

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
    return await migrateSchema(query);
  } finally {
    await query.close?.();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const result = await runDeployMigrations();
    console.log(JSON.stringify({status: 'ok', ...result}));
  } catch (error) {
    console.error(
      JSON.stringify({
        status: 'failed',
        errorType: error instanceof Error ? error.name : 'UnknownError',
        message:
          error instanceof Error ? error.message : 'Schema migration failed.',
      }),
    );
    process.exitCode = 1;
  }
}
