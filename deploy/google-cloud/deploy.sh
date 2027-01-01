#!/usr/bin/env bash
# Builds the image, runs the migrations as a Cloud Run job, then deploys the service. Creates no database, secret or
# project. Not yet run against Google Cloud, and blocked for real use until the item in README.md is fixed.
#   PROJECT_ID=... REGION=us-east4 SQL_INSTANCE=... PUBLIC_ORIGIN=https://... deploy/google-cloud/deploy.sh
set -euo pipefail
: "${PROJECT_ID:?Set PROJECT_ID to the Google Cloud project}"
: "${REGION:?Set REGION, for example us-east4}"
: "${SQL_INSTANCE:?Set SQL_INSTANCE to the Cloud SQL instance name}"
: "${PUBLIC_ORIGIN:?Set PUBLIC_ORIGIN to the https address people will use}"

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
SERVICE=partner-portal-jawn
IMAGE="$REGION-docker.pkg.dev/$PROJECT_ID/$SERVICE/$SERVICE:$(git -C "$ROOT" rev-parse --short HEAD)"
CONNECTION="$PROJECT_ID:$REGION:$SQL_INSTANCE"
SECRETS="DATABASE_URL=DATABASE_URL:latest,BETTER_AUTH_SECRET=BETTER_AUTH_SECRET:latest,OWNER_SETUP_CODE=OWNER_SETUP_CODE:latest,AUDIT_CHECKPOINT_SIGNING_KEY=AUDIT_CHECKPOINT_SIGNING_KEY:latest"

gcloud builds submit "$ROOT" --project "$PROJECT_ID" --tag "$IMAGE"

gcloud run jobs deploy "$SERVICE-migrate" --project "$PROJECT_ID" --region "$REGION" --image "$IMAGE" \
  --set-cloudsql-instances "$CONNECTION" --set-secrets "$SECRETS" --set-env-vars NODE_ENV=production \
  --command node --args=--enable-source-maps,artifacts/api-server/dist/migrate-deploy.mjs
gcloud run jobs execute "$SERVICE-migrate" --project "$PROJECT_ID" --region "$REGION" --wait

gcloud run deploy "$SERVICE" --project "$PROJECT_ID" --region "$REGION" --image "$IMAGE" \
  --add-cloudsql-instances "$CONNECTION" --set-secrets "$SECRETS" \
  --set-env-vars "NODE_ENV=production,PUBLIC_ORIGIN=$PUBLIC_ORIGIN" --port 8080 --allow-unauthenticated
