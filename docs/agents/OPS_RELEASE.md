# Ops / Release Agent Playbook

## Mission
Keep escrowarena.com available, secure, and recoverable. All prod changes are scripted/auditable.

## Current production layout
- App: `/opt/wager-arena` (owner `wager`, `.env` mode 600)
- Service: `wager-arena.service` (runs as `wager`)
- Bot: `/opt/wager-arena-bot` (owner `wager-arena-bot`, service runs as `wager-arena-bot`)
- Proxy: Caddy (`/etc/caddy/Caddyfile`) -> `127.0.0.1:3000`, `/hooks/cashapp*` -> `127.0.0.1:3050`
- DB: local Postgres 16, DB `wager_arena`
- Firewall: UFW allows 22/80/443 only

## Standard commands
```bash
/opt/wager-arena/ops/smoke-check.sh
sudo /opt/wager-arena/ops/deploy.sh
sudo /usr/local/sbin/wager-arena-backup
journalctl -u wager-arena -n 200 --no-pager
systemctl status wager-arena wager-arena-bot caddy postgresql@16-main
```

## Deploy rule
- Use `ops/deploy.sh` (backup -> install -> typecheck/tests -> build -> migrate deploy -> restart -> health check).
- Never edit prod code ad-hoc. Commit to git, then deploy.
- For emergency hotfix only: use `--skip-tests` is NOT default; document reason and follow up with full gate.

## Backups / restore
- Nightly cron: `/etc/cron.d/wager-arena-backup` runs 03:15 UTC, logs `/var/log/wager-arena-backup.log`.
- Dumps: `/var/backups/wager-arena/*.dump` (custom pg_dump, 14-day retention). Offsite rsync optional via `OFFSITE_RSYNC_TARGET`.
- Restore (destructive; do maintenance window):
  1. stop app: `systemctl stop wager-arena`
  2. restore: `pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$PG_DUMP_URL" /var/backups/wager-arena/<file>.dump`
  3. start app: `systemctl start wager-arena`
  4. smoke check.

## Security baseline
- Keep `.env` files 600; never commit secrets.
- UFW only 22/80/443. Postgres listens locally.
- Services run as non-root (`wager`, `wager-arena-bot`), `NoNewPrivileges`/`ProtectSystem` set.
- Swap enabled (2G) at `/swapfile`.
- `fail2ban` installed/enabled.
- Rotate/administer secrets via env + systemd restart, not in code.

## Monitoring / alerts
- Health: `https://escrowarena.com/api/health` (also local `127.0.0.1:3000/api/health`).
- Discord ops bot handles status/logs/stats/alerts (configured in `/opt/wager-arena-bot/.env`).
- Watch for: service restarts, failed health checks, stuck jobs, disk/memory pressure, DB errors.