// node:http listener for Render: adapts requests to lib/routes.js and serves the staff console and the
// person's consent page.
import http from 'node:http';
import { handle } from './routes.js';
import { ensureSchema } from './store.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Content-Digest, Signature-Input, Signature',
};

const MAX_BODY = 1024 * 1024;

class TooLarge extends Error {}

const readBody = (req) => new Promise((resolve, reject) => {
  if (Number(req.headers['content-length']) > MAX_BODY) return reject(new TooLarge());
  const chunks = [];
  let size = 0;
  req.on('data', (c) => {
    size += c.length;
    if (size > MAX_BODY) return reject(new TooLarge());
    chunks.push(c);
  });
  // The raw bytes, because partner signatures cover the exact body (RFC 9530 Content-Digest).
  req.on('end', () => resolve(Buffer.concat(chunks)));
  req.on('error', reject);
});

// The pages are self-contained, so they get the OWASP Secure Headers Project set that fits them: no
// framing by other sites (clickjacking on the consent page), no MIME sniffing, no referrer.
const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
  'Content-Security-Policy': "frame-ancestors 'none'", 'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
};

// env holds OWNER_SETUP_CODE and AUDIT_CHECKPOINT_SIGNING_KEY. pages maps a path such as /consent.html
// to its HTML. Tables are created or updated once, before the first request is handled.
export function createServer(q, env, pages) {
  let schemaReady = null;
  return http.createServer(async (req, res) => {
    try {
      schemaReady ??= ensureSchema(q).catch((err) => { schemaReady = null; throw err; });
      await schemaReady;
      const { pathname } = new URL(req.url, 'http://local');
      if (req.method === 'GET' && Object.hasOwn(pages, pathname)) {
        res.writeHead(200, PAGE_HEADERS);
        return res.end(pages[pathname]);
      }
      const raw = req.method === 'GET' ? Buffer.alloc(0) : await readBody(req);
      let body = null;
      if (raw.length) { try { body = JSON.parse(raw.toString('utf8')); } catch { body = null; } }
      const proto = req.headers['x-forwarded-proto'] || 'http';
      const origin = `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
      // Render sits behind Cloudflare, which overwrites cf-connecting-ip with the real client address, so a client cannot forge it.
      // Without it, the last x-forwarded-for entry is the one the nearest proxy appended.
      const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map((a) => a.trim()).filter(Boolean);
      const ip = String(req.headers['cf-connecting-ip'] || '').trim() || forwarded[forwarded.length - 1] || req.socket.remoteAddress || 'unknown';
      if (req.headers['x-debug-ip']) console.log('IPDEBUG', JSON.stringify({ xff: req.headers['x-forwarded-for'], cf: req.headers['cf-connecting-ip'], tci: req.headers['true-client-ip'], remote: req.socket.remoteAddress, ip }));
      const out = await handle(
        { method: req.method, path: pathname, headers: req.headers, body, rawBody: raw, ip },
        q,
        { OWNER_SETUP_CODE: env.OWNER_SETUP_CODE, AUDIT_CHECKPOINT_SIGNING_KEY: env.AUDIT_CHECKPOINT_SIGNING_KEY, PUBLIC_ORIGIN: origin },
      );
      // out.headers carries Set-Cookie for staff and person sign-in.
      const headers = { ...CORS, 'Cache-Control': 'no-store', ...(out.headers || {}) };
      if (out.text !== undefined) { res.writeHead(out.status, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(out.text); }
      if (out.body === null) { res.writeHead(out.status, headers); return res.end(); }
      res.writeHead(out.status, { ...headers, 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out.body));
    } catch (err) {
      if (err instanceof TooLarge) {
        res.writeHead(413, { ...CORS, 'Cache-Control': 'no-store', 'Content-Type': 'application/json', Connection: 'close' });
        return res.end(JSON.stringify({ success: false, error: 'Request body is over 1 MB.' }));
      }
      console.error(err);
      res.writeHead(500, { ...CORS, 'Cache-Control': 'no-store', 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: 'Internal error.' }));
    }
  });
}
