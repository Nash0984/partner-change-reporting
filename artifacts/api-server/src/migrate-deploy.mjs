// Applies the versioned schema migrations to the database this deployment uses.
// Railway runs it as the pre-deploy command, so a new release never starts on an older schema.
// Render's free plan has no pre-deploy step; there the server applies them itself (RUN_MIGRATIONS_AT_STARTUP).
// Each migration is applied once, inside a transaction, and checked against its stored checksum.
import {runDeployMigrations} from './deploy-migrations.js';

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
