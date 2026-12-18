#!/usr/bin/env bash
# ZCode Sites start.sh for PostPilot (Next.js standalone + SQLite).
# Runs in the foreground on 0.0.0.0:3000. Dependencies ship in ./node_modules.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

export NODE_ENV=production
export PORT="${PORT:-3000}"
export HOST=0.0.0.0 HOSTNAME=0.0.0.0
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=768}"
export DATA_DIR="${DATA_DIR:-$PWD/data}"
mkdir -p "$DATA_DIR"

# ── Database ─────────────────────────────────────────────────────────────────
# SQLite under $DATA_DIR (writable). The instance's data is temporary; on a
# fresh boot we copy the empty schema-seeded database from the package.
export DATABASE_URL="file:$DATA_DIR/postpilot.db"
if [ ! -f "$DATA_DIR/postpilot.db" ]; then
  cp db/postpilot-empty.db "$DATA_DIR/postpilot.db"
fi

# ── Runtime configuration (demo values for this deployment) ─────────────────
# These are NOT production secrets — they were generated for this demo site.
# NEXTAUTH_URL is set to the public site URL; sessions/tokens reset if rotated.
export NEXTAUTH_URL="${NEXTAUTH_URL:-http://localhost:3000}"
export NEXTAUTH_SECRET="${NEXTAUTH_SECRET:-demo-site-only-secret-6f2b91c47ad0e38f5c19}"
export TOKEN_ENCRYPTION_KEY="${TOKEN_ENCRYPTION_KEY:-demo-site-only-key-2c81f7b4e0d63a95}"
export CRON_SECRET="${CRON_SECRET:-demo-cron-secret}"
export NEXT_PUBLIC_SITE_URL="${NEXT_PUBLIC_SITE_URL:-$NEXTAUTH_URL}"
# IG_APP_ID / IG_APP_SECRET intentionally unset: real Instagram connection
# requires the owner's Meta app credentials, which are not uploaded here.

exec node server.js
