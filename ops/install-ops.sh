#!/usr/bin/env bash
set -euo pipefail
# Install/refresh ops scripts + cron jobs on this VPS (idempotent).
APP_DIR="${APP_DIR:-/opt/wager-arena}"

install -m 750 -o root -g root "$APP_DIR/ops/backup-db.sh" /usr/local/sbin/wager-arena-backup
install -m 750 -o root -g root "$APP_DIR/ops/health-monitor.sh" /usr/local/sbin/wager-arena-healthcheck
install -m 750 -o root -g root "$APP_DIR/ops/preflight.sh" /usr/local/sbin/wager-arena-preflight
install -m 750 -o root -g root "$APP_DIR/ops/smoke-check.sh" /usr/local/sbin/wager-arena-smoke
install -m 750 -o root -g root "$APP_DIR/ops/status.sh" /usr/local/sbin/wager-arena-status

cat > /etc/cron.d/wager-arena-backup <<'CRON'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
15 3 * * * root /usr/local/sbin/wager-arena-backup >> /var/log/wager-arena-backup.log 2>&1
CRON
chmod 644 /etc/cron.d/wager-arena-backup

cat > /etc/cron.d/wager-arena-health <<'CRON'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
*/5 * * * * root /usr/local/sbin/wager-arena-healthcheck
CRON
chmod 644 /etc/cron.d/wager-arena-health

cat > /etc/logrotate.d/wager-arena <<'LR'
/var/log/wager-arena-backup.log /var/log/wager-arena-health.log {
  weekly
  rotate 8
  compress
  delaycompress
  missingok
  notifempty
  copytruncate
}
LR

echo "installed ops scripts + cron/logrotate"
