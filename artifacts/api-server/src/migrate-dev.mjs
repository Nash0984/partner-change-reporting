import { neon } from '@neondatabase/serverless';
import { migrateSchema } from './partner-reporting/schema-migrations.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('Development schema changes cannot run in production.');
}
if (process.env.NEON_DATABASE_URL) {
  throw new Error('Refusing to migrate while NEON_DATABASE_URL is configured. Confirm that external database target first.');
}
if (!process.env.DATABASE_URL?.trim()) {
  throw new Error('The development DATABASE_URL is not configured.');
}

const sql = neon(process.env.DATABASE_URL);
const query = (text, params = []) => sql.query(text, params);
query.tx = (statements) =>
  sql.transaction(statements.map(([text, params]) => sql.query(text, params)));

try {
  const result = await migrateSchema(query);
  console.log(JSON.stringify({ status: 'ok', ...result }));
} catch (error) {
  console.error(JSON.stringify({
    status: 'failed',
    errorType: error instanceof Error ? error.name : 'UnknownError',
    message: error instanceof Error ? error.message : 'Schema migration failed.',
  }));
  process.exitCode = 1;
}
