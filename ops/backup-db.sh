#!/usr/bin/env bash
set -euo pipefail

# Nightly/adhoc logical backup for the local wager_arena Postgres DB.
# - Runs as root via cron/systemd timer; reads DATABASE_URL from /opt/wager-arena/.env
# - Writes compressed custom-format dump to /var/backups/wager-arena
# - Keeps 14 days locally. Optional offsite copy if OFFSITE_RSYNC_TARGET is set.
#
# Install (cron example, daily 03:15 UTC):
#   install -m 750 -o root -g root /opt/wager-arena/ops/backup-db.sh /usr/local/sbin/wager-arena-backup
#   echo '15 3 * * * root /usr/local/sbin/wager-arena-backup >> /var/log/wager-arena-backup.log 2>&1' > /etc/cron.d/wager-arena-backup

APP_DIR="${APP_DIR:-/opt/wager-arena}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/wager-arena}"
KEEP_DAYS="${KEEP_DAYS:-14}"
OFFSITE_RSYNC_TARGET="${OFFSITE_RSYNC_TARGET:-}"   # e.g. user@backup-host:/backups/escrowarena/
RSYNC_SSH="${RSYNC_SSH:-}"   # e.g. ssh -i /root/.ssh/id_ed25519_wager_backup -o BatchMode=yes
CONFIG_FILE="${CONFIG_FILE:-/etc/wager-arena/backup.env}"
# Optional config file (keeps secrets/targets out of the repo)
if [ -f "$CONFIG_FILE" ]; then
  # shellcheck disable=SC1090
  . "$CONFIG_FILE"
fi

umask 077
mkdir -p "$BACKUP_DIR"

if [ ! -f "$ENV_FILE" ]; then
  echo "[backup] missing env file: $ENV_FILE" >&2
  exit 1
fi

# Extract DATABASE_URL without printing it.
DATABASE_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | tail -n1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' -e "s/^'//" -e "s/'$//")"
# pg_dump doesn't accept Prisma's ?schema=... query param; strip query string for the dump.
PG_DUMP_URL="${DATABASE_URL%%\?*}"
if [ -z "$DATABASE_URL" ]; then
  echo "[backup] DATABASE_URL not set in $ENV_FILE" >&2
  exit 1
fi

ts="$(date -u +%Y%m%dT%H%M%SZ)"
host="$(hostname -s 2>/dev/null || echo vps)"
out="$BACKUP_DIR/wager_arena_${host}_${ts}.dump"

echo "[backup] starting pg_dump -> $out"
# pg_dump reads the connection string; --format=custom is compact and restorable with pg_restore.
pg_dump --dbname="$PG_DUMP_URL" --format=custom --no-owner --no-privileges --file="$out"

# quick integrity check
pg_restore --list "$out" >/dev/null

# compress (keep .dump as pg custom is already compressed; add gzip only if desired)
chmod 600 "$out"
echo "[backup] ok $(du -h "$out" | cut -f1) $out"

# prune old backups
find "$BACKUP_DIR" -type f -name 'wager_arena_*.dump' -mtime +"$KEEP_DAYS" -print -delete || true

# optional offsite copy (configure SSH key + target)
if [ -n "$OFFSITE_RSYNC_TARGET" ]; then
  echo "[backup] rsync offsite -> $OFFSITE_RSYNC_TARGET"
  if [ -n "$RSYNC_SSH" ]; then
    rsync -az --chmod=600 -e "$RSYNC_SSH" "$out" "$OFFSITE_RSYNC_TARGET"
  else
    rsync -az --chmod=600 "$out" "$OFFSITE_RSYNC_TARGET"
  fi
fi

echo "[backup] done"