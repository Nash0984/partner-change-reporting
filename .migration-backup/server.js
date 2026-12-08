// Render entry point: connects Neon Postgres and serves the API, the staff console and the consent page.
import { readFileSync } from 'node:fs';
import { neon } from '@neondatabase/serverless';
import { createServer } from './lib/server.js';

for (const name of ['DATABASE_URL']) {
  if (!process.env[name]) { console.error(`Missing required environment variable ${name}.`); process.exit(1); }
}

const sql = neon(process.env.DATABASE_URL);
const q = (text, params = []) => sql.query(text, params);
// Non-interactive transaction over HTTP: every statement commits together or none do.
// Returns each statement's rows, in order.
q.tx = (statements) => sql.transaction(statements.map(([text, params]) => sql.query(text, params)));

const page = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const indexHtml = page('./index.html');
const pages = { '/': indexHtml, '/index.html': indexHtml, '/consent.html': page('./consent.html') };
const server = createServer(q, { OWNER_SETUP_CODE: process.env.OWNER_SETUP_CODE, AUDIT_CHECKPOINT_SIGNING_KEY: process.env.AUDIT_CHECKPOINT_SIGNING_KEY }, pages);
const port = Number(process.env.PORT) || 3000;
server.listen(port, () => console.log(`Listening on ${port}`));
process.on('SIGTERM', () => server.close(() => process.exit(0)));
