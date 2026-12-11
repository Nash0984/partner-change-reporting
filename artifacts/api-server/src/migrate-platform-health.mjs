import {createPgQuery} from './pg-client.js';
import {migratePlatformHealthSchema} from './platform-health/schema.js';

if (process.env.PLATFORM_HEALTH_MODE !== 'central') {
  throw new Error(
    'Set PLATFORM_HEALTH_MODE=central before running platform-health migrations.',
  );
}

const connectionString = process.env.PLATFORM_HEALTH_DATABASE_URL;
if (!connectionString) {
  throw new Error(
    'PLATFORM_HEALTH_DATABASE_URL must point to the separate central operations database.',
  );
}

const query = createPgQuery(connectionString);
try {
  const result = await migratePlatformHealthSchema(query);
  process.stdout.write(
    result.applied.length
      ? `Applied platform health migration: ${result.applied.join(', ')}\n`
      : `Platform health database is current at ${result.current}.\n`,
  );
} finally {
  await query.close();
}
