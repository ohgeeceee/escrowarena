#!/usr/bin/env bash
set -euo pipefail
# Convenience log viewer.
# Usage: ops/logs.sh [service] [lines]
SERVICE="${1:-wager-arena}"
LINES="${2:-120}"
case "$SERVICE" in
  app|wager-arena) UNIT="wager-arena.service" ;;
  bot|wager-arena-bot) UNIT="wager-arena-bot.service" ;;
  caddy) UNIT="caddy.service" ;;
  postgres|db) UNIT="postgresql@16-main.service" ;;
  *) UNIT="$SERVICE" ;;
esac
exec journalctl -u "$UNIT" -n "$LINES" --no-pager