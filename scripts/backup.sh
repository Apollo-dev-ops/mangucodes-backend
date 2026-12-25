#!/usr/bin/env bash
set -euo pipefail

: "${SUPABASE_DATABASE_URL:?SUPABASE_DATABASE_URL is required}"

TS=$(date -u +%Y%m%dT%H%M%SZ)
OUT_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$OUT_DIR"
OUT="$OUT_DIR/mangucodes-$TS.dump"

PG_DUMP="${PG_DUMP:-pg_dump}"
# Prefer the bundled binary if present.
if [ -x "/workspace/chats/f3eaeeece021ab29a773eb15/.tools/pg/postgresql-17.12.0-x86_64-unknown-linux-gnu/bin/pg_dump" ]; then
  PG_DUMP="/workspace/chats/f3eaeeece021ab29a773eb15/.tools/pg/postgresql-17.12.0-x86_64-unknown-linux-gnu/bin/pg_dump"
fi

"$PG_DUMP" --format=custom --no-owner --no-privileges "$SUPABASE_DATABASE_URL" -f "$OUT"
echo "backup written: $OUT"