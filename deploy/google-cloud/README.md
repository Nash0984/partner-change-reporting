# Google Cloud (planned)

The owner chose Google Cloud on January 1, 2027, in a new project kept apart from other apps. Production is still on Railway. Nothing has been created in Google Cloud, and these files have not been run there.

## Blocker: the app needs a database login that bypasses row-level security

Cloud SQL has no superuser and does not give its users `BYPASSRLS`. The app relies on it: tables force row-level security, and platform actions run without an agency selected.

Reproduced on January 1, 2027 with a local PostgreSQL 16 user that could only create roles and databases, like Cloud SQL's `postgres` user:

- all migrations applied
- creating the owner account failed with `new row violates row-level security policy for table "audit_log"`

The likely fix is a policy that admits the application's own login role by name, instead of relying on the attribute. It changes how agencies are kept apart, so it needs its own pull request and tests, including one that runs as such a user. `isAgencyTenancySchemaReady({requireBypassRls: true})` must change with it.

## Steps after the fix

1. Create the project, link billing and turn on Cloud Run, Cloud SQL Admin, Cloud Build, Artifact Registry and Secret Manager.
2. Create an Artifact Registry Docker repository named `partner-portal-jawn`.
3. Create a Cloud SQL PostgreSQL instance with daily backups and point-in-time recovery (`--backup-start-time`, `--enable-point-in-time-recovery`), then a database and user.
4. Add the secrets `DATABASE_URL`, `BETTER_AUTH_SECRET`, `OWNER_SETUP_CODE` and `AUDIT_CHECKPOINT_SIGNING_KEY`. The database address has this form: `postgres://USER:PASSWORD@localhost/DATABASE?host=/cloudsql/PROJECT:REGION:INSTANCE`. Keep the signing key the same as today's, so old checkpoints still verify.
5. Give the Cloud Run service account the Cloud SQL Client and Secret Manager Secret Accessor roles.
6. Run `deploy.sh`.
7. Check that the visitor address in the logs is the visitor's. `resolveClientIp` takes the last `x-forwarded-for` entry, which is wrong behind a load balancer.
8. Restore a backup once, to prove it works.
9. Copy the data, move the DNS record, and keep Railway until the owner says to remove it.
