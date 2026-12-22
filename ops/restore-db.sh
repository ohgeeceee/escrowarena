#!/usr/bin/env bash
set -euo pipefail

# Restore a pg_dump custom-format backup into DATABASE_URL.
# DANGEROUS: this overwrites DB objects/data. Use a maintenance window.
#
# Usage:
#   sudo /opt/wager-arena/ops/restore-db.sh /var/backups/wager-arena/wager_arena_<host>_<ts>.dump
#
# Requires CONFIRM_RESTORE=YES to proceed.

APP_DIR="${APP_DIR:-/opt/wager-arena}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"
SERVICE="${SERVICE:-wager-arena}"
DUMP_FILE="${1:-}"

if [ -z "$DUMP_FILE" ]; then
  echo "usage: $0 /path/to/backup.dump" >&2
  exit 2
fi
if [ ! -f "$DUMP_FILE" ]; then
  echo "[restore] dump not found: $DUMP_FILE" >&2
  exit 1
fi
if [ "${CONFIRM_RESTORE:-}" != "YES" ]; then
  echo "[restore] refusing to run without CONFIRM_RESTORE=YES" >&2
  echo "[restore] example: CONFIRM_RESTORE=YES sudo -E $0 $DUMP_FILE" >&2
  exit 2
fi
if [ ! -f "$ENV_FILE" ]; then
  echo "[restore] missing env file: $ENV_FILE" >&2
  exit 1
fi

DATABASE_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
PG_URL="${DATABASE_URL%%\?*}"
if [ -z "$PG_URL" ]; then
  echo "[restore] DATABASE_URL not set" >&2
  exit 1
fi

echo "[restore] verifying dump..."
pg_restore --list "$DUMP_FILE" >/dev/null

echo "[restore] stopping $SERVICE..."
systemctl stop "$SERVICE" || true

echo "[restore] restoring $DUMP_FILE ..."
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$PG_URL" "$DUMP_FILE"

echo "[restore] starting $SERVICE..."
systemctl start "$SERVICE"
sleep 4
curl -fsS http://127.0.0.1:3000/api/health || { echo "[restore] HEALTH CHECK FAILED" >&2; exit 1; }
echo
echo "[restore] done"