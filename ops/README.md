# Ops scripts (production)

All scripts are safe-by-default where possible. Read each script before running.

## Daily/monitoring
- `preflight.sh` — read-only checks (services, health, env presence/perms, disk/mem/swap, backup, git). Exit non-zero on hard failures.
- `smoke-check.sh` — quick health/services/listeners/log tail.
- `status.sh` — full status snapshot.
- `health-monitor.sh` — cron-friendly health check (logs `/var/log/wager-arena-health.log`, optional `ALERT_WEBHOOK_URL` Discord webhook).

## Backup/restore
- `backup-db.sh` — `pg_dump` custom backup to `/var/backups/wager-arena` (14-day retention). Installed as `/usr/local/sbin/wager-arena-backup`; cron `/etc/cron.d/wager-arena-backup` (03:15 UTC).
- `restore-db.sh <dump>` — **destructive** restore. Requires `CONFIRM_RESTORE=YES`; stops app, restores, starts app, health-checks.

## Deploy/logs
- `deploy.sh` — safe deploy: backup -> `npm ci` -> typecheck/tests -> build -> `prisma migrate deploy` -> restart -> health check. Use `--no-pull` for current tree; avoid `--skip-tests`.
- `logs.sh [app|bot|caddy|postgres] [lines]` — journalctl helper.

## Install/copy
Scripts are tracked in git. Cron uses installed copies in `/usr/local/sbin/`.
Refresh/install all ops + cron/logrotate:
```bash
sudo /opt/wager-arena/ops/install-ops.sh
```

## Config (not in git)
- `/etc/wager-arena/backup.env` — `OFFSITE_RSYNC_TARGET`, optional `RSYNC_SSH`, `KEEP_DAYS`.
- `/etc/wager-arena/monitor.env` — optional `ALERT_WEBHOOK_URL` (Discord/Slack webhook), health URLs.

## Restore drill (verified pattern)
Use a scratch DB first (never prod):
```bash
sudo -u postgres createdb -O wager wager_arena_restore_drill
pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$PG_DUMP_URL_RESTORE_DRILL" /var/backups/wager-arena/<dump>
# verify counts, then drop drill DB
```
The production restore script is `ops/restore-db.sh` (requires `CONFIRM_RESTORE=YES`).
