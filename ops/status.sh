#!/usr/bin/env bash
set -euo pipefail
# Full status snapshot (read-only).
APP_DIR="${APP_DIR:-/opt/wager-arena}"
echo "== Escrow Arena status =="
echo "host=$(hostname -s) time=$(date -u +%FT%TZ)"
echo
echo "-- services --"
systemctl is-active wager-arena wager-arena-bot caddy postgresql@16-main fail2ban || true
echo
echo "-- health --"
curl -fsS http://127.0.0.1:3000/api/health || true
echo
curl -fsS https://escrowarena.com/api/health || true
echo
echo
echo "-- ports --"
ss -ltnp | grep -E ':80|:443|:3000|:3050|:5432' || true
echo
echo "-- disk/mem/swap --"
df -h / | tail -n 1
free -h | grep -E 'Mem|Swap'
echo
echo "-- latest backup --"
ls -1t /var/backups/wager-arena/wager_arena_*.dump 2>/dev/null | head -n 1 || echo "(none)"
echo
echo "-- git --"
git -C "$APP_DIR" --no-pager log --oneline -1 2>/dev/null || true
git -C "$APP_DIR" status --short 2>/dev/null || true
git -C "$APP_DIR" remote -v 2>/dev/null || true
