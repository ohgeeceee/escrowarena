#!/usr/bin/env bash
set -euo pipefail

# Quick production smoke checks (read-only). Safe to run anytime.
BASE_URL="${BASE_URL:-http://127.0.0.1:3000}"
PUBLIC_URL="${PUBLIC_URL:-https://escrowarena.com}"

echo "== services =="
systemctl is-active wager-arena wager-arena-bot caddy postgresql@16-main

echo "== local health =="
curl -fsS "$BASE_URL/api/health" && echo

echo "== public health =="
curl -fsS "$PUBLIC_URL/api/health" && echo

echo "== listeners =="
ss -ltnp | grep -E ':80|:443|:3000|:3050|:5432' || true

echo "== recent wager-arena errors (last 10 min) =="
journalctl -u wager-arena --since "10 min ago" --no-pager -p warning..alert | tail -n 40 || true

echo "== disk/mem =="
df -h / | tail -n 1
free -h | grep -E 'Mem|Swap'
