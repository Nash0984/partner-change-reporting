# Render migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Serve the existing API and staff console from a plain Node server that deploys to Render.

**Architecture:** `lib/server.js` builds a `node:http` listener from a query function and env, so tests run it against PGlite. `server.js` is the entry point: it connects Neon, then listens on `PORT`. `api/index.js` and `vercel.json` stay until Render is verified.

**Tech Stack:** Node 22, `node:http`, `@neondatabase/serverless` 1.2.0, `node:test`, PGlite 0.5.10.

**Spec:** `docs/superpowers/specs/2026-12-05-render-migration-design.md`

## Global Constraints

- No new dependencies.
- `lib/routes.js`, `lib/rules.js`, `lib/store.js`, `lib/openapi.js` stay unchanged.
- Responses keep the CORS headers (`GET, POST, OPTIONS`; allowed headers `Content-Type, X-Partner-API-Key, X-Staff-Token, Authorization`) and `Cache-Control: no-store` from `api/index.js`.
- Secrets `DATABASE_URL` and `STAFF_TOKEN` are never committed.

## Review Focus

- Invalid JSON body: behaves as `api/index.js` does (body becomes `null`, route returns its own error).
- `OPTIONS` preflight: returns CORS headers with an empty body, status from `handle`.
- Unknown path: 404 from `handle`, and `/` serves `index.html` only for `GET`.
- `x-forwarded-for` with several addresses: first one is the client IP.
- `PUBLIC_ORIGIN` follows `x-forwarded-proto` and `x-forwarded-host` behind Render's proxy.

---

### Task 1: Request listener

**Files:**
- Create: `lib/server.js`
- Test: `test/server.test.js`

**Interfaces:**
- Produces: `createServer(q: QueryFn, env: { STAFF_TOKEN: string }, indexHtml: string): http.Server`. `q` is the same function `handle` takes, including `q.tx`.

- [ ] **Step 1: Write failing tests** in `test/server.test.js`. Reuse the PGlite `before` setup from `test/api.test.js`, start `createServer(q, env, '<html>console</html>')` on port 0, and use `fetch`. Tests:
  - `GET /openapi.json` returns 200 and `openapi` equal to `'3.1.0'`.
  - `GET /` returns 200, content type `text/html`, body `<html>console</html>`; `POST /` does not return the page.
  - `OPTIONS /v1/activity-certifications` returns `access-control-allow-origin: *` and allow-methods `GET, POST, OPTIONS`.
  - `POST /v1/activity-certifications` with the demo Eastside key and a valid body returns the same status and `accepted` result `handle` gives directly.
  - Malformed JSON body to the same route returns a 4xx, not a 500.
  - Every response has `cache-control: no-store`.
  - Requests with no partner key are rate limited per IP (`lib/routes.js:44`): send 101 to a `/v1` route with `x-forwarded-for: 1.1.1.1, 2.2.2.2`, then one with `1.1.1.1, 3.3.3.3`; the 101st and the next both return 429, proving only the first address counts.
  - `x-forwarded-proto: https` and `x-forwarded-host: example.test` makes the `/openapi.json` server URL start with `https://example.test`.
- [ ] **Step 2: Run** `node --test test/server.test.js`. Expected: FAIL, `lib/server.js` missing.
- [ ] **Step 3: Implement `createServer`** in `lib/server.js`. Read the body to a string, `JSON.parse` in try/catch to `null`, map the request to `handle`'s shape as `api/index.js` does (`/v1/*` and `/openapi.json` pass through as paths, no query rewrite needed), serve `indexHtml` for `GET /`, set the CORS and cache headers, end with `JSON.stringify(out.body)` or empty for `null`.
- [ ] **Step 4: Run** `node --test`. Expected: all tests pass, including the original 23.
- [ ] **Step 5: Commit** `git add lib/server.js test/server.test.js && git commit -m "Add node:http listener for the API and console"`

### Task 2: Entry point and Render blueprint

**Files:**
- Create: `server.js`, `render.yaml`
- Modify: `package.json` (add `"start": "node server.js"`), `README.md` (Layout and a Deploy section naming Render, env vars and the health check)

**Interfaces:**
- Consumes: `createServer` from Task 1.

- [ ] **Step 1: Implement `server.js`**: import `neon`, build `q` and `q.tx` exactly as in `api/index.js`, read `index.html` with `readFileSync`, fail fast with a clear message if `DATABASE_URL` or `STAFF_TOKEN` is unset, listen on `process.env.PORT || 3000`, close on `SIGTERM`.
- [ ] **Step 2: Write `render.yaml`**: one `web` service, `runtime: node`, `buildCommand: npm ci --omit=dev`, `startCommand: npm start`, `healthCheckPath: /openapi.json`, `NODE_VERSION: 22`, `DATABASE_URL` and `STAFF_TOKEN` with `sync: false`.
- [ ] **Step 3: Verify** `PORT=3999 DATABASE_URL= STAFF_TOKEN= npm start` exits non-zero with the missing variable message, and `npm test` passes.
- [ ] **Step 4: Commit** `git add server.js render.yaml package.json README.md && git commit -m "Add Render entry point and blueprint"`

### Task 3: Deploy and verify (needs the owner)

- [ ] **Step 1:** Owner creates the Render service from `render.yaml` and sets `DATABASE_URL` and `STAFF_TOKEN`. Claude does not create it without a go.
- [ ] **Step 2:** `curl https://<service>.onrender.com/openapi.json` returns the spec, and the console loads at `/`.
- [ ] **Step 3:** Follow-up PR deletes `api/index.js` and `vercel.json` and updates the README live URL.
