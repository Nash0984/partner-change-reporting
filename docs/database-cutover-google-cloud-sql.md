# Move the production database to Google Cloud SQL

Status: plan, not started. Nothing in this plan has been run. Owner: Graham. Budget: about $25 a month.

The goal is one long-term durable production database: managed Postgres 17 on Google Cloud SQL with automated backups and point-in-time recovery. The app needs no code change. It reads the database address from an environment variable.

## What the app needs from the database

These come from the code, so the new database must meet them.

- **Postgres 17.** The same major version as today. No extensions are used.
- **A login user that can create roles and bypass row-level security.** The migrations create the role `agency_tenant_runtime` and grant it to the login user. The platform admin screens require the login user to bypass row-level security (`rolsuper` or `rolbypassrls`).
- **Address variable order.** The app reads `RAILWAY_DATABASE_URL`, then `NEON_DATABASE_URL`, then `DATABASE_URL`, and uses the first one that is set. Cutover must set the new address in the variable that wins, and remove the old ones.
- **Migrations at deploy.** Railway runs `migrate-deploy.mjs` before each release, against the database the app resolves. An empty new database gets every migration on its first deploy.
- **Recording staging** uses its own `RECORDING_DATABASE_URL`. It must never point at production.

## Step 0: find out where production is today

Neon returned a quota error (HTTP 402) for the project that held production on Dec 19, and the health check now says no owner exists. Before anything else, someone reads the host in the Railway service's database address (the host only, never the password).

| Today's database | What it means for the plan |
| --- | --- |
| Neon `partner-portal-jawn` | Over quota. It cannot be dumped until the plan is upgraded or the quota resets (shown as Jan 1, 2027). |
| A Railway Postgres | Dump it over Railway's TCP proxy. |
| Empty or new | There is nothing to move. Use the fresh start path. |

## Choose a path

The product has no real client cases yet. Every case is sample data.

- **Fresh start (recommended if today's data is only samples).** Create the empty Cloud SQL database, deploy, create the owner with the setup code. Lost: sample cases, sample partner keys, the audit log history, staff accounts. The owner then enrolls a second factor as usual.
- **Move the data.** Dump today's database and restore it. Kept: everything, including the signed audit chain and every staff second factor. Costs one short outage and one rehearsal.

## Step 1: build the Cloud SQL instance (Graham)

1. Create a Google Cloud project with billing and a budget alert at $25.
2. Create a Cloud SQL for PostgreSQL instance: version 17, Enterprise edition, region close to Railway's region.
3. Size: start with `db-g1-small`. The app opens up to 12 connections per service, and the smallest shared-core size may allow too few. Check the monthly price in Google's calculator. Shared-core sizes are not covered by Cloud SQL's availability SLA.
4. Storage: 10 GB SSD with automatic increase and a limit.
5. Backups: automated daily backups, point-in-time recovery on, 7 days of log retention, 14 backups kept.
6. Protection: deletion protection on. Require encrypted connections. Pick a maintenance window outside staff hours.
7. Create a database named `partner_portal`.
8. Create a login user for the app. Store its password in Railway variables only, never in the repo or in chat.

## Step 2: reach it from Railway

Do not open the instance to the whole internet. Use the Cloud SQL Auth Proxy as its own Railway service in the same project.

1. Create a Google service account with only the Cloud SQL Client role. Create one key for it and store it as a secret variable on the proxy service.
2. Deploy the proxy image `gcr.io/cloud-sql-connectors/cloud-sql-proxy` as a Railway service. Its command listens on `0.0.0.0:5432` and names the instance as `PROJECT:REGION:INSTANCE`. Check the proxy's current documentation for the exact flags and the credentials variable.
3. The app's address then points at the proxy over Railway's private network: `postgresql://USER:PASSWORD@PROXY_SERVICE.railway.internal:5432/partner_portal`. The proxy encrypts the link to Google.
4. Alternative: allow Railway's fixed outbound IPs (a paid Railway feature) and use `sslmode=require`. This is simpler but opens a public address.

## Step 3: rehearse on an empty database (gate)

Run this before any data moves. It decides whether Cloud SQL works for this app.

1. As the app's login user, run `select rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname = current_user;`. The app needs `rolcreaterole` and either `rolsuper` or `rolbypassrls`.
2. If the user lacks `rolbypassrls`, try `alter role USER bypassrls;` as the built-in `postgres` user. If Cloud SQL refuses, try using `postgres` as the app's login user.
3. Point a one-off Railway run at the empty database and run `node --enable-source-maps artifacts/api-server/dist/migrate-deploy.mjs`. Expect every migration through the latest to apply.
4. Check the readiness query the app uses: the role `agency_tenant_runtime` exists, has no login and no bypass, and the current user bypasses row-level security.
5. If steps 1 to 4 cannot pass, stop. The fallback is Neon on a paid plan, which needs no code change.

## Step 4: cutover window

Choose a quiet time. Expect 15 to 30 minutes of downtime for a database this small.

Fresh start path:
1. Set `DATABASE_URL` to the Cloud SQL address on the production API service. Delete `RAILWAY_DATABASE_URL` and `NEON_DATABASE_URL` from it.
2. Deploy. The pre-deploy command applies all migrations.
3. Create the owner at the owner setup screen with the setup code. Enroll the second factor and save the backup codes.

Move the data path:
1. Stop the production API service, so nothing writes.
2. On the new database, create the role first: `create role agency_tenant_runtime nologin noinherit nobypassrls;` then `grant agency_tenant_runtime to APP_USER with inherit false, set true;`.
3. Dump the old database: `pg_dump --no-owner --format=custom OLD_URL > prod.dump`. Keep privileges in the dump, because the row-level security grants depend on them.
4. Restore into the empty `partner_portal`: `pg_restore --no-owner --dbname NEW_URL prod.dump`. The dump includes `schema_migrations`, so the deploy sees what is already applied.
5. Compare row counts for every table between old and new.
6. Set `DATABASE_URL` as in the fresh start path, then deploy.

## Step 5: verify

- `/api/healthz` returns 200, and `/v1/health` says the database is connected and the owner is configured (move path) or not yet configured (fresh start).
- Sign in as the owner with a password and a code. Open Platform health and Platform accounts.
- Create a test staff account and check it can sign in and enroll.
- Move path only: the audit log page shows the earlier entries, and the daily checkpoint job runs.
- In Cloud SQL, confirm a backup runs, and do one test restore to a scratch instance. Delete the scratch instance afterward.

## Rollback

Keep the old database untouched for 7 days. To roll back, set the old address variable again, remove the new one, and redeploy. Anything written to the new database after cutover is lost on rollback, so decide in the first hours.

## After the move

- Delete the old database after 7 days, once a test restore from Cloud SQL has worked.
- Rotate the database password and the service account key at least once a year.
- Update the README and `AGENTS.md` database notes so they name Cloud SQL as the production database.
- Repeat the test restore every quarter.

## Open questions

- Which database does production use today (Step 0)?
- Is today's data only samples, so a fresh start is acceptable?
- Which region is the Railway service in?
- Which database does staging use?
