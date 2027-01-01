#!/usr/bin/env bash
# Flood limits for nginx, the web server in front of the API.
#
#   bash deploy/harden_nginx.sh               turn the limits on (safe to run again)
#   bash deploy/harden_nginx.sh --cloudflare  also trust Cloudflare to tell us the visitor's real
#                                             address. Run this BEFORE switching Cloudflare on for
#                                             api.glysmork.com, or every visitor looks like Cloudflare.
#   bash deploy/harden_nginx.sh --undo        remove everything this script added
#
# What it sets:
#   - one visitor address sending more than 150 requests a second to the app (after a burst of
#     600) is answered "429" by nginx itself; those requests never reach the app.
#     A campus or a mobile network can put hundreds of people behind ONE address, so this is
#     generous on purpose (about 1,300 active members behind one address). If you ever have
#     more than that in one place, raise it:  RATE=400 BURST=1600 bash deploy/harden_nginx.sh
#     (There is deliberately NO limit on open connections per address: every online member
#     keeps one connection open, and a test with 400 members behind one address showed that
#     such a limit locks real people out.)
#   - a visitor who sends a request very slowly is dropped after 15 s (was 60 s)
#   - nginx can hold 8192 connections at once (was 768)
#   - the nginx version number is no longer shown
#
# Every line it adds ends with "# glysmork-limits". The new settings are checked with
# "nginx -t" and the site is opened once; if either fails, the old files are put back.
set -euo pipefail

RATE=${RATE:-150}          # requests a second per address
BURST=${BURST:-600}
WORKER_CONNECTIONS=${WORKER_CONNECTIONS:-8192}

NGINX_CONF=${NGINX_CONF:-/etc/nginx/nginx.conf}
CONF_D=${CONF_D:-/etc/nginx/conf.d}
BACKUPS=${BACKUPS:-/etc/nginx/glysmork-backups}
SERVER_NAME=${SERVER_NAME:-api.glysmork.com}
CHECK_URL=${CHECK_URL:-https://$SERVER_NAME/admin/login/}
SITE=${SITE:-$(sudo grep -lsR "server_name[[:space:]]\+$SERVER_NAME" /etc/nginx/sites-enabled/ | head -1)}
[ -n "$SITE" ] || { echo "Could not find the nginx site for $SERVER_NAME"; exit 1; }
SITE=$(readlink -f "$SITE")
ZONES=$CONF_D/glysmork-limits.conf
CLOUDFLARE=$CONF_D/glysmork-cloudflare.conf
TAG='# glysmork-limits'
MODE=${1:-on}

BACKUP=$BACKUPS/$(date -u +%Y%m%d-%H%M%S)
sudo mkdir -p "$BACKUP"
sudo cp "$NGINX_CONF" "$BACKUP/nginx.conf"
sudo cp "$SITE" "$BACKUP/site"
for f in "$ZONES" "$CLOUDFLARE"; do [ -f "$f" ] && sudo cp "$f" "$BACKUP/"; done

restore() {
    sudo cp "$BACKUP/nginx.conf" "$NGINX_CONF"
    sudo cp "$BACKUP/site" "$SITE"
    for f in "$ZONES" "$CLOUDFLARE"; do
        if [ -f "$BACKUP/$(basename "$f")" ]; then sudo cp "$BACKUP/$(basename "$f")" "$f"; else sudo rm -f "$f"; fi
    done
}

remove_added_lines() {
    sudo sed -i "/$TAG\$/d" "$SITE"
    # "worker_connections 8192; # glysmork-limits was 768"  ->  "worker_connections 768;"
    sudo sed -i -E "s/worker_connections[[:space:]]+[0-9]+;[[:space:]]*$TAG was ([0-9]+)/worker_connections \1;/" "$NGINX_CONF"
    sudo sed -i "/$TAG\$/d" "$NGINX_CONF"
}

apply_and_check() {
    if ! sudo nginx -t 2>/tmp/nginx-test.log; then
        cat /tmp/nginx-test.log
        restore
        echo "NOT CHANGED: nginx did not accept the new settings, so the old ones were put back."
        exit 1
    fi
    sudo systemctl reload nginx
    sleep 2
    code=$(curl -s -o /dev/null -m 20 -w '%{http_code}' "$CHECK_URL" || true)
    if [ "$code" != "200" ]; then
        restore
        sudo nginx -t 2>/dev/null && sudo systemctl reload nginx
        echo "NOT CHANGED: the site answered $code with the new settings, so the old ones were put back."
        exit 1
    fi
}

if [ "$MODE" = "--undo" ]; then
    remove_added_lines
    sudo rm -f "$ZONES" "$CLOUDFLARE"
    apply_and_check
    echo "NGINX LIMITS REMOVED"
    exit 0
fi

if [ "$MODE" = "--cloudflare" ]; then
    # Cloudflare's own list of its addresses. Only requests that really come from these
    # addresses are allowed to say who the visitor is.
    V4=$(curl -fsS -m 20 "${CF_V4_URL:-https://www.cloudflare.com/ips-v4}")
    V6=$(curl -fsS -m 20 "${CF_V6_URL:-https://www.cloudflare.com/ips-v6}")
    COUNT=$(printf '%s\n%s\n' "$V4" "$V6" | grep -cE '^[0-9a-fA-F:.]+/[0-9]+$' || true)
    [ "$COUNT" -ge 10 ] || { echo "Could not read Cloudflare's address list; nothing changed."; exit 1; }
    {
        echo "# Cloudflare sits in front of this server: take the visitor's real address from it."
        echo "# Written by deploy/harden_nginx.sh --cloudflare on $(date -u +%F). Run it again to refresh the list."
        printf '%s\n%s\n' "$V4" "$V6" | grep -E '^[0-9a-fA-F:.]+/[0-9]+$' | sed 's/.*/set_real_ip_from &;/'
        echo "real_ip_header CF-Connecting-IP;"
    } | sudo tee "$CLOUDFLARE" > /dev/null
fi

# --- limits ----------------------------------------------------------------------------------
remove_added_lines   # start clean, so running again never doubles a line

sudo tee "$ZONES" > /dev/null <<EOF
# Glysmork flood limits, counted per visitor address. Written by deploy/harden_nginx.sh.
limit_req_zone \$binary_remote_addr zone=glys_req:10m rate=${RATE}r/s;
EOF

# In the site: general settings once, after the first client_max_body_size (or server_name) line...
ANCHOR='client_max_body_size'
sudo grep -q "$ANCHOR" "$SITE" || ANCHOR='server_name'
sudo awk -v anchor="$ANCHOR" -v tag="$TAG" -v burst="$BURST" '
    { print }
    !done && $0 ~ anchor {
        print "    server_tokens off; " tag
        print "    client_header_timeout 15s; " tag
        print "    client_body_timeout 30s; " tag
        print "    send_timeout 30s; " tag
        print "    limit_req_status 429; " tag
        done = 1
    }
    # ...and the request limit wherever requests are handed to the app (not for photos and files).
    $0 ~ /proxy_pass[ \t]+http:\/\/(localhost|127\.0\.0\.1):/ {
        print "        limit_req zone=glys_req burst=" burst " nodelay; " tag
    }
' "$SITE" | sudo tee "$SITE.new" > /dev/null
sudo cp "$SITE.new" "$SITE" && sudo rm -f "$SITE.new"

# In nginx.conf: room for more connections at once.
if ! sudo grep -q "worker_connections[[:space:]]\+$WORKER_CONNECTIONS;" "$NGINX_CONF"; then
    sudo sed -i -E "s/worker_connections[[:space:]]+([0-9]+);/worker_connections $WORKER_CONNECTIONS; $TAG was \1/" "$NGINX_CONF"
fi
if ! sudo grep -q 'worker_rlimit_nofile' "$NGINX_CONF"; then
    sudo sed -i "0,/^pid /s//worker_rlimit_nofile 32768; $TAG\n&/" "$NGINX_CONF"
fi

apply_and_check
echo "   added to the site:      $(sudo grep -c "$TAG\$" "$SITE") lines"
echo "   connections at once:    $(sudo grep -oE 'worker_connections[[:space:]]+[0-9]+' "$NGINX_CONF" | grep -oE '[0-9]+')"
[ -f "$CLOUDFLARE" ] && echo "   Cloudflare addresses:   $(sudo grep -c set_real_ip_from "$CLOUDFLARE") ranges trusted"
echo "   previous files kept in: $BACKUP"
echo "NGINX LIMITS ON"
