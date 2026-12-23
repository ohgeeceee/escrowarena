#!/usr/bin/env bash
set -euo pipefail

# Lightweight health monitor. Intended for cron (every 5 min).
# Logs to /var/log/wager-arena-health.log. Exits non-zero on failure.
# Optional: set ALERT_WEBHOOK_URL (Discord webhook) to notify on failure.

LOG_FILE="${LOG_FILE:-/var/log/wager-arena-health.log}"
LOCAL_URL="${LOCAL_URL:-http://127.0.0.1:3000/api/health}"
PUBLIC_URL="${PUBLIC_URL:-https://escrowarena.com/api/health}"
ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"
CONFIG_FILE="${CONFIG_FILE:-/etc/wager-arena/monitor.env}"
if [ -f "$CONFIG_FILE" ]; then
  # shellcheck disable=SC1090
  . "$CONFIG_FILE"
fi

ts() { date -u +%FT%TZ; }
log() { echo "$(ts) $*" >> "$LOG_FILE"; }

fail() {
  local msg="$1"
  log "FAIL: $msg"
  if [ -n "$ALERT_WEBHOOK_URL" ]; then
    curl -fsS -H 'Content-Type: application/json' \
      -d "{\"content\":\"[escrowarena health] $msg\"}" "$ALERT_WEBHOOK_URL" >/dev/null 2>&1 || true
  fi
  exit 1
}

# services
for svc in wager-arena caddy postgresql@16-main; do
  systemctl is-active --quiet "$svc" || fail "service down: $svc"
done

# local health (source of truth)
curl -fsS --max-time 10 "$LOCAL_URL" >/dev/null || fail "local health check failed: $LOCAL_URL"

# public health (warn-level signal but treat as failure after local passes? keep as warn)
if ! curl -fsS --max-time 10 "$PUBLIC_URL" >/dev/null; then
  log "WARN: public health check failed: $PUBLIC_URL"
fi

log "OK"