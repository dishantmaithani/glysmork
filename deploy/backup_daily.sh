#!/usr/bin/env bash
# Daily database backup for api.glysmork.com. Run by cron (see deploy/setup_compliance.sh).
# Keeps 30 days of backups in ~/db-backups and checks each file can be read back.
set -euo pipefail
cd /home/ubuntu/glysmork
DIR=/home/ubuntu/db-backups
mkdir -p "$DIR" && chmod 700 "$DIR"
DB_NAME=$(grep '^DATABASE_URL=' .env | sed -E 's#.*/([^/?]+)(\?.*)?$#\1#')
DB_NAME=${DB_NAME:-chat}
OUT="$DIR/daily-$(date -u +%Y%m%d-%H%M%S).dump"
sudo -u postgres pg_dump -Fc "$DB_NAME" > "$OUT"
pg_restore --list "$OUT" > /dev/null
chmod 600 "$OUT"
find "$DIR" -name 'daily-*.dump' -mtime +30 -delete
echo "$(date -u +%FT%TZ) backup ok $OUT $(du -h "$OUT" | cut -f1)"
