// node:http listener for Render: adapts requests to lib/routes.js and serves the staff console.
import http from 'node:http';
import { handle } from './routes.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Partner-API-Key, X-Staff-Token, Authorization',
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
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

export function createServer(q, env, indexHtml) {
  return http.createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url, 'http://local');
      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(indexHtml);
      }
      const raw = req.method === 'GET' ? '' : await readBody(req);
      let body = null;
      if (raw) { try { body = JSON.parse(raw); } catch { body = null; } }
      const proto = req.headers['x-forwarded-proto'] || 'http';
      const origin = `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
      const out = await handle(
        { method: req.method, path: pathname, headers: req.headers, body, ip },
        q,
        { STAFF_TOKEN: env.STAFF_TOKEN, PUBLIC_ORIGIN: origin },
      );
      const headers = { ...CORS, 'Cache-Control': 'no-store' };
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
