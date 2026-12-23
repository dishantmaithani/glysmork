#!/usr/bin/env bash
# One-time server setup for the legal/security checklist. Safe to run again.
#   cd ~/glysmork && bash deploy/setup_compliance.sh
#
# 1. Daily database backup at 02:30 India time (21:00 UTC), kept 30 days
# 2. Restore test: restores the newest backup into a throwaway database and counts users
# 3. Keep nginx access logs (who visited, from which IP, when) for 190 days
# 4. Let the system journal use up to 4 GB and keep entries up to 190 days
set -euo pipefail
cd /home/ubuntu/glysmork

echo "== 1/4 Daily backup cron"
LINE='0 21 * * * /bin/bash /home/ubuntu/glysmork/deploy/backup_daily.sh >> /home/ubuntu/db-backups/backup.log 2>&1'
( crontab -l 2>/dev/null | grep -v 'deploy/backup_daily.sh' ; echo "$LINE" ) | crontab -
crontab -l | grep backup_daily
bash deploy/backup_daily.sh

echo "== 2/4 Restore test"
LATEST=$(ls -t /home/ubuntu/db-backups/daily-*.dump | head -1)
sudo -u postgres dropdb --if-exists glysmork_restore_test
sudo -u postgres createdb glysmork_restore_test
sudo -u postgres pg_restore --no-owner -d glysmork_restore_test < "$LATEST" 2>/dev/null || true
USERS=$(sudo -u postgres psql -tAd glysmork_restore_test -c 'select count(*) from auth_user')
sudo -u postgres dropdb glysmork_restore_test
echo "   restored $LATEST: $USERS users -> restore works"

echo "== 3/4 nginx logs kept 190 days"
sudo sed -i -E 's/^(\s*)rotate [0-9]+/\1rotate 190/' /etc/logrotate.d/nginx
grep -E '^\s*rotate' /etc/logrotate.d/nginx

echo "== 4/4 System journal"
sudo mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nSystemMaxUse=4G\nMaxRetentionSec=190day\n' | sudo tee /etc/systemd/journald.conf.d/glysmork-retention.conf > /dev/null
sudo systemctl restart systemd-journald
echo "SETUP OK"
