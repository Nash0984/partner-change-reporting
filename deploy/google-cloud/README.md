# Google Cloud (planned)

The owner chose Google Cloud on January 1, 2027, in a new project kept apart from other apps. Production is still on Railway. Nothing has been created in Google Cloud, and these files have not been run there.

## Row-level security

Cloud SQL has no superuser and does not give its users `BYPASSRLS`, and the app's tables force row-level security. Migration `0029_platform_control_access` handles this: the app's login joins the `agency_platform_control` role, which each of those tables admits. The agency role is not a member, so agency-scoped queries stay limited to their agency.

Checked on January 1, 2027 with a local PostgreSQL 16 user that could only create roles and databases: the migrations applied, the owner account was created and passed its second factor. This has not been tried on Cloud SQL itself. A later migration that forces row-level security on a new table must add the same policy; `test/platform-access.test.js` fails if it does not.

## Steps

1. Create the project, link billing and turn on Cloud Run, Cloud SQL Admin, Cloud Build, Artifact Registry and Secret Manager.
2. Create an Artifact Registry Docker repository named `partner-portal-jawn`.
3. Create a Cloud SQL PostgreSQL instance with daily backups and point-in-time recovery (`--backup-start-time`, `--enable-point-in-time-recovery`), then a database and user.
4. Add the secrets `DATABASE_URL`, `BETTER_AUTH_SECRET`, `OWNER_SETUP_CODE` and `AUDIT_CHECKPOINT_SIGNING_KEY`. The database address has this form: `postgres://USER:PASSWORD@localhost/DATABASE?host=/cloudsql/PROJECT:REGION:INSTANCE`. Keep the signing key the same as today's, so old checkpoints still verify.
5. Give the Cloud Run service account the Cloud SQL Client and Secret Manager Secret Accessor roles.
6. Run `deploy.sh`.
7. Check that the visitor address in the logs is the visitor's. `resolveClientIp` takes the last `x-forwarded-for` entry, which is wrong behind a load balancer.
8. Restore a backup once, to prove it works.
9. Copy the data, move the DNS record, and keep Railway until the owner says to remove it.
