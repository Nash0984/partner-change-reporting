// Vercel function: adapts the platform request to lib/routes.js and connects to Neon Postgres.
import { neon } from '@neondatabase/serverless';
import { handle } from '../lib/routes.js';
import { ensureSchema } from '../lib/store.js';

const sql = neon(process.env.DATABASE_URL);
const q = (text, params = []) => sql.query(text, params);
// Non-interactive transaction over HTTP: every statement commits together or none do.
q.tx = (statements) => sql.transaction(statements.map(([text, params]) => sql.query(text, params)));

// Create or update tables once per cold start, before the first request is handled.
let schemaReady = null;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Content-Digest, Signature-Input, Signature',
};

// The path the client called, still percent-encoded, because partner signatures cover the exact address.
// Through the vercel.json rewrite the path arrives as ?route=; each segment is encoded again the way
// encodeURIComponent does, which is how clients and the page build case ids into addresses.
function routePath(req) {
  const url = new URL(req.url, 'http://local');
  if (url.pathname.startsWith('/v1/') || url.pathname === '/openapi.json') return url.pathname;
  const route = url.searchParams.get('route');
  if (route) return '/v1/' + route.split('/').map(encodeURIComponent).join('/');
  if (url.searchParams.get('doc') === 'openapi') return '/openapi.json';
  return url.pathname;
}

const MAX_BODY_BYTES = 1024 * 1024;
async function readRawBody(req) {
  if (req.method === 'GET' || req.method === 'OPTIONS') return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  schemaReady ??= ensureSchema(q).catch((err) => { schemaReady = null; throw err; });
  await schemaReady;
  // Partner signatures cover the exact body bytes (RFC 9530 Content-Digest), so the body is read raw
  // here and parsed once. Vercel's req.body helper is never touched, so the stream is still unread.
  const rawBody = await readRawBody(req);
  if (rawBody === null) return res.status(413).json({ success: false, error: 'The request body is over 1 MB.' });
  let body = null;
  if (rawBody.length) { try { body = JSON.parse(rawBody.toString('utf8')); } catch { body = null; } }
  const proto = req.headers['x-forwarded-proto'] || 'https';
  const origin = `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
  const out = await handle(
    { method: req.method, path: routePath(req), headers: req.headers, body, rawBody, ip: String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown' },
    q,
    { OWNER_SETUP_CODE: process.env.OWNER_SETUP_CODE, AUDIT_CHECKPOINT_SIGNING_KEY: process.env.AUDIT_CHECKPOINT_SIGNING_KEY, PUBLIC_ORIGIN: origin },
  );
  for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(out.headers || {})) res.setHeader(k, v);
  if (out.text !== undefined) return res.status(out.status).setHeader('Content-Type', 'text/plain; charset=utf-8').send(out.text);
  if (out.body === null) return res.status(out.status).end();
  res.status(out.status).json(out.body);
}
