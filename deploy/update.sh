#!/usr/bin/env bash
# Update the live backend (api.glysmork.com) to the newest code on GitHub's main branch.
#
# On the server:   cd ~/glysmork && git pull && bash deploy/update.sh
#
# 1. backs up the database first (kept in ~/db-backups), so any update can be undone
# 2. installs any new Python packages
# 3. applies database changes (migrations)
# 4. restarts the API and onboarding services
# 5. checks the API answers
set -euo pipefail
cd /home/ubuntu/glysmork
VENV=/home/ubuntu/venv

echo "== 1/5 Backing up the database"
mkdir -p ~/db-backups && chmod 700 ~/db-backups
DB_NAME=$(grep '^DATABASE_URL=' .env | sed -E 's#.*/([^/?]+)(\?.*)?$#\1#')
DB_NAME=${DB_NAME:-chat}
OUT=~/db-backups/pre-update-$(date -u +%Y%m%d-%H%M%S).dump
sudo -u postgres pg_dump -Fc "$DB_NAME" | tee "$OUT" > /dev/null
pg_restore --list "$OUT" > /dev/null && echo "   backup ok: $OUT ($(du -h "$OUT" | cut -f1))"

echo "== 2/5 Python packages"
"$VENV/bin/pip" install -q -r requirements.txt

echo "== 3/5 Database changes"
set -a; . ./.env; set +a
"$VENV/bin/python" manage.py migrate --noinput
"$VENV/bin/python" manage.py collectstatic --noinput -v 0 || true

echo "== 4/5 Restarting"
sudo systemctl restart glysmork-api glysmork-onboarding
sleep 5
systemctl is-active glysmork-api glysmork-onboarding

echo "== 5/5 Checking the API"
code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8000/admin/login/ -H 'Host: api.glysmork.com')
echo "   admin login page: HTTP $code"
[ "$code" = "200" ] && echo "UPDATE OK" || { echo "UPDATE PROBLEM: check  sudo journalctl -u glysmork-api -n 50"; exit 1; }
