#!/usr/bin/env bash
set -euo pipefail

# Safe manual deploy for /opt/wager-arena (production, single-node).
# Usage:
#   sudo /opt/wager-arena/ops/deploy.sh            # pull/checkout current main + build + migrate + restart
#   sudo /opt/wager-arena/ops/deploy.sh --no-pull  # deploy current working tree as-is
#
# Assumptions: git repo at /opt/wager-arena, systemd service wager-arena, .env present.
# Safety: backup DB before migrate, run typecheck+tests before restart, health check after.

APP_DIR="${APP_DIR:-/opt/wager-arena}"
SERVICE="${SERVICE:-wager-arena}"
BRANCH="${BRANCH:-main}"
NO_PULL=0
SKIP_TESTS=0

for arg in "$@"; do
  case "$arg" in
    --no-pull) NO_PULL=1 ;;
    --skip-tests) SKIP_TESTS=1 ;; # emergency only
    *) echo "unknown arg: $arg" >&2; exit 2 ;;
  esac
done

run_as_wager() {
  sudo -u wager -H bash -lc "$*"
}

echo "[deploy] starting $(date -u +%FT%TZ) on $(hostname -s)"
cd "$APP_DIR"

if [ $NO_PULL -eq 0 ]; then
  echo "[deploy] fetching git..."
  git fetch --all --prune
  git checkout "$BRANCH"
  git pull --ff-only origin "$BRANCH"
fi

echo "[deploy] installing deps..."
run_as_wager "cd '$APP_DIR' && npm ci"

if [ $SKIP_TESTS -eq 0 ]; then
  echo "[deploy] typecheck..."
  run_as_wager "cd '$APP_DIR' && npm run typecheck"
  echo "[deploy] tests..."
  run_as_wager "cd '$APP_DIR' && npm test"
else
  echo "[deploy] SKIPPING tests (--skip-tests)"
fi

echo "[deploy] build..."
run_as_wager "cd '$APP_DIR' && npm run build"

echo "[deploy] backup db..."
/usr/local/sbin/wager-arena-backup || bash "$APP_DIR/ops/backup-db.sh"

echo "[deploy] prisma migrate deploy..."
run_as_wager "cd '$APP_DIR' && npx prisma migrate deploy"

echo "[deploy] restarting $SERVICE..."
systemctl restart "$SERVICE"
sleep 4
systemctl --no-pager --full status "$SERVICE" | sed -n '1,25p'

echo "[deploy] health check..."
curl -fsS http://127.0.0.1:3000/api/health || { echo "[deploy] HEALTH CHECK FAILED" >&2; exit 1; }
echo
echo "[deploy] done $(date -u +%FT%TZ)"