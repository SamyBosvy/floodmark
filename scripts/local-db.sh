#!/usr/bin/env bash
# Starts a throwaway local Postgres with the Floodmark schema, for the database tests.
# Usage: scripts/local-db.sh <schema.sql or migrations dir> [seed csv dir]   (prints the socket dir)
set -euo pipefail
DIR="${FLOODMARK_PGDIR:-/tmp/floodmark-pg}"
PORT="${FLOODMARK_PGPORT:-54329}"
pg() { nix shell nixpkgs#postgresql_16 -c "$@"; }
if [ -d "$DIR/data" ]; then pg pg_ctl -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; fi
rm -rf "$DIR"; mkdir -p "$DIR"
chown -R nobody "$DIR" 2>/dev/null || true
run() { if [ "$(id -u)" = 0 ]; then su nobody -s /bin/sh -c "$*"; else sh -c "$*"; fi; }
BIN="$(dirname "$(pg which postgres)")"
run "$BIN/initdb -D $DIR/data -U postgres -A trust >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR -c listen_addresses=' -l $DIR/log -w start >/dev/null"
PSQL="$BIN/psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -q"
$PSQL -f src/test/db/supabase-stub.sql
if [ -d "$1" ]; then for f in $(ls "$1"/*.sql | sort); do $PSQL -f "$f"; done; else $PSQL -f "$1"; fi
if [ -n "${2:-}" ]; then
  for t in workspaces merchants daily_totals disputes evidence reserves score_results ai_drafts decisions audit_events settings setting_changes; do
    cols=$(head -1 "$2/$t.csv")
    $PSQL -c "\\copy public.$t($cols) from '$2/$t.csv' with csv header"
  done
fi
echo "$BIN/psql -h $DIR -p $PORT -U postgres"
