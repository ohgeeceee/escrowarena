#!/usr/bin/env bash
set -euo pipefail

# Pre-deploy/preflight checks. Read-only. Exits non-zero on hard failures.
APP_DIR="${APP_DIR:-/opt/wager-arena}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env}"
FAIL=0

ok() { echo "[OK]  $*"; }
warn() { echo "[WARN] $*"; }
bad() { echo "[FAIL] $*"; FAIL=1; }

echo "== Escrow Arena preflight =="
echo "host=$(hostname -s) time=$(date -u +%FT%TZ)"

# services
for svc in wager-arena wager-arena-bot caddy postgresql@16-main fail2ban; do
  if systemctl is-active --quiet "$svc"; then ok "service active: $svc"; else bad "service not active: $svc"; fi
done
# staging is optional but should be healthy if present
if systemctl list-unit-files | grep -q '^wager-arena-staging.service'; then
  if systemctl is-active --quiet wager-arena-staging; then ok "service active: wager-arena-staging (optional)"; else warn "service not active: wager-arena-staging (optional)"; fi
  if curl -fsS http://127.0.0.1:3100/api/health >/dev/null 2>&1; then ok "staging health endpoint OK"; else warn "staging health endpoint FAILED"; fi
fi

# health
if curl -fsS http://127.0.0.1:3000/api/health >/dev/null; then ok "local health endpoint OK"; else bad "local health endpoint FAILED"; fi
if curl -fsS https://escrowarena.com/api/health >/dev/null; then ok "public health endpoint OK"; else warn "public health endpoint check failed"; fi

# env/secrets presence (no values)
if [ -f "$ENV_FILE" ]; then
  ok "env file exists: $ENV_FILE"
  perms=$(stat -c '%a' "$ENV_FILE")
  [ "$perms" = "600" ] && ok ".env perms 600" || bad ".env perms are $perms (expected 600)"
  for key in DATABASE_URL AUTH_ENCRYPTION_KEY APP_ORIGIN; do
    if grep -qE "^${key}=.+" "$ENV_FILE"; then ok "env key present: $key"; else warn "env key missing/empty: $key"; fi
  done
else
  bad "missing env file: $ENV_FILE"
fi

# disk/mem/swap
swap=$(free -m | awk '/Swap:/ {print $2}')
[ "${swap:-0}" -ge 512 ] && ok "swap present (${swap}MB)" || warn "swap low/missing (${swap}MB)"
disk_avail=$(df -Pm / | awk 'NR==2 {print $4}')
[ "${disk_avail:-0}" -ge 1024 ] && ok "disk available ${disk_avail}MB" || warn "disk low ${disk_avail}MB"
mem_avail=$(free -m | awk '/Mem:/ {print $7}')
[ "${mem_avail:-0}" -ge 256 ] && ok "mem available ${mem_avail}MB" || warn "mem available low ${mem_avail}MB"

# backups
latest_backup=$(ls -1t /var/backups/wager-arena/wager_arena_*.dump 2>/dev/null | head -n1 || true)
if [ -n "$latest_backup" ]; then
  ok "latest backup: $(basename "$latest_backup")"
else
  warn "no DB backups found in /var/backups/wager-arena"
fi

# git
if git -C "$APP_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  ok "git repo present ($(git -C "$APP_DIR" --no-pager log --oneline -1))"
  if [ -n "$(git -C "$APP_DIR" status --short)" ]; then warn "git working tree is dirty"; else ok "git working tree clean"; fi
else
  warn "not a git repo: $APP_DIR"
fi

if [ $FAIL -ne 0 ]; then
  echo "PREFLIGHT: FAIL"
  exit 1
fi
echo "PREFLIGHT: PASS (warnings possible)"