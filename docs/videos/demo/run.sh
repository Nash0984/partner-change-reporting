#!/usr/bin/env bash
# Records the narrated demo videos from this checkout against a throwaway local database. See README.md.
#   DEMO_DATABASE_URL=postgres://... docs/videos/demo/run.sh [agency] [partner] [investor]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
export WORK_DIR="${WORK_DIR:-$ROOT/docs/videos/out/demo}"
export KOKORO_DIR="${KOKORO_DIR:-$HOME/.video-creation-skills/kokoro}"
mkdir -p "$WORK_DIR/videos" "$WORK_DIR/audio" "$WORK_DIR/work"

# Refuses anything but a local database named demo_video, before the drop below.
node -e "import('$HERE/local-only.mjs').then(m => m.requireLocalDatabase(process.env.DEMO_DATABASE_URL)).catch(e => { console.error(e.message); process.exit(1) })"
MAINTENANCE_URL="${DEMO_DATABASE_URL%/demo_video}/postgres"

pids=()
stop_servers() {
  for pid in "${pids[@]:-}"; do [ -n "$pid" ] && kill "$pid" 2>/dev/null && wait "$pid" 2>/dev/null || true; done
  pids=()
}
trap stop_servers EXIT

secret() { node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"; }

start_server() { # port, log name, extra environment
  (cd "$ROOT/artifacts/api-server" &&
    exec env PORT="$1" PUBLIC_ORIGIN="http://localhost:$1" RECORDING_ENVIRONMENT=staging \
      RECORDING_DATABASE_URL="$DEMO_DATABASE_URL" NODE_ENV=production RUN_MIGRATIONS_AT_STARTUP=true "${@:3}" \
      node dist/index.mjs >"$WORK_DIR/work/$2.log" 2>&1) &
  pids+=($!)
  for _ in $(seq 60); do
    curl -sf "http://localhost:$1/api/healthz" >/dev/null && return 0
    sleep 1
  done
  echo "The server on port $1 did not start. See $WORK_DIR/work/$2.log." >&2
  return 1
}

for name in "${@:-agency partner investor}"; do
  for video in $name; do
    stop_servers
    psql -q "$MAINTENANCE_URL" -c 'drop database if exists demo_video with (force)' -c 'create database demo_video'
    export BETTER_AUTH_SECRET="$(secret)" OWNER_SETUP_CODE="$(secret)"
    start_server 8080 staff AGENCY_KEY=alder-valley
    start_server 8081 public DEMONSTRATION_AGENCY=true
    node "$HERE/seed.mjs"
    node "$HERE/record.mjs" "$video"
  done
done
echo "Videos are in $WORK_DIR/videos"
