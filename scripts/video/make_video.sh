#!/usr/bin/env bash
# Re-record the walkthrough against the real app.
# Needs: Python 3 + playwright (pip install playwright), Chrome, ffmpeg.
# VIDEO_DATABASE_URL (optional): a THROWAWAY database. Its gtm_pulse schema is dropped and re-seeded.
#   Without it, the app runs offline on fixtures.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PORT="${VIDEO_PORT:-3020}"
OUT="$ROOT/scripts/video/out"
rm -rf "$OUT"; mkdir -p "$OUT"
cd "$ROOT/app"
if [ -n "${VIDEO_DATABASE_URL:-}" ]; then
  node -e "const {Client}=require('pg');(async()=>{const c=new Client({connectionString:process.env.VIDEO_DATABASE_URL});await c.connect();await c.query('DROP SCHEMA IF EXISTS gtm_pulse CASCADE');await c.end()})()"
  GTM_PULSE_ADMIN_DATABASE_URL="$VIDEO_DATABASE_URL" node src/db-setup.js --app-role >/dev/null
  SERVER_ENV="DATABASE_URL=${VIDEO_APP_DATABASE_URL:?set VIDEO_APP_DATABASE_URL to the gtm_pulse_app login for the video database}"
else
  SERVER_ENV="DATABASE_URL="
fi
env $SERVER_ENV PORT="$PORT" SLACK_BOT_TOKEN= SLACK_APP_TOKEN= node src/index.js > "$OUT/server.log" 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for i in $(seq 1 50); do curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null && break; sleep 0.2; done
python3 "$ROOT/scripts/video/record.py" --url "http://127.0.0.1:$PORT" --chrome "${CHROME:-/usr/bin/google-chrome}"
python3 "$ROOT/scripts/video/encode.py"
