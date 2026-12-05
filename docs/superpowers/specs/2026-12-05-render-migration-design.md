# Move hosting from Vercel to Render

## Intent
All other projects run on Render and Cloudflare. This one is the only Vercel project. Hosting it on Render removes one platform account, one deploy flow and one bill.

## Goals
- Same API: `/v1/*`, `/openapi.json`, same responses, same CORS and `Cache-Control` headers.
- Staff console (`index.html`) served from the same Render service at `/`.
- Same Neon Postgres database. `DATABASE_URL` and `STAFF_TOKEN` stay the two secrets.

## Non-goals
- No change to `lib/` rules, routes, store or tests.
- No move to Cloudflare Workers or D1.
- No database move.

## Approaches
1. Render web service running a plain Node 22 server (picked).
2. Cloudflare Workers with the Neon HTTP driver (rejected: edge-to-Neon round trips, user chose Render).
3. Stay on Vercel (rejected: user wants one platform).

## Design
- `server.js`: `node:http` server. Reads the body, maps the URL to the same request object `api/index.js` builds, calls `handle()` from `lib/routes.js`, writes the response. Serves `index.html` at `/`. Listens on `PORT`.
- `render.yaml`: one Node web service, `npm start`, env vars `DATABASE_URL` and `STAFF_TOKEN` (set in the dashboard, not committed), health check `/openapi.json`.
- `package.json`: add `"start": "node server.js"`.
- `test/server.test.js`: starts `server.js` on an ephemeral port against PGlite and checks `/openapi.json`, one `/v1` call, CORS preflight and `/`.
- `api/index.js` and `vercel.json` stay until the Render service is verified, then a follow-up deletes them.
- README: deploy section and live URL change after cutover.

## My calls
- Keep the Neon HTTP driver, so the code path matches what the tests and production use today.
- Render plan (free or paid) is the owner's choice. Free instances sleep after 15 minutes idle, which slows the first partner request.

## Left to the builder
Request size limit, graceful shutdown, log format.
