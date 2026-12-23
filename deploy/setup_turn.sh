#!/bin/bash
# Install coturn on this server as the TURN relay for video/audio calls (friend calls and Roulette).
#
# Calls first try to connect the two people directly. When that fails (mobile data, strict
# NATs, office Wi-Fi), the browsers relay the media through this server instead.
#
# Usage, on the server (safe to run again):
#   cd /home/ubuntu/glysmork && sudo bash deploy/setup_turn.sh
#
# Afterwards the AWS security group must allow, from anywhere:
#   UDP 3478, TCP 3478, and UDP 49152-49352 (the relay ports below).
#
# Logins are time-limited (TURN REST API): the Django API signs them with TURN_SECRET,
# so there are no TURN passwords to manage. See calls/views.py.
set -euo pipefail

PROJECT_DIR="/home/ubuntu/glysmork"
DOMAIN="api.glysmork.com"
MIN_PORT=49152
MAX_PORT=49352   # ~2 ports per relayed call => roughly 100 relayed calls at once
cd "$PROJECT_DIR"

echo "== 1/4 Install coturn"
DEBIAN_FRONTEND=noninteractive apt-get install -y coturn >/dev/null

echo "== 2/4 Find this server's IP addresses (EC2 metadata)"
TOKEN=$(curl -sf -X PUT http://169.254.169.254/latest/api/token \
    -H 'X-aws-ec2-metadata-token-ttl-seconds: 60')
PUBLIC_IP=$(curl -sf -H "X-aws-ec2-metadata-token: $TOKEN" \
    http://169.254.169.254/latest/meta-data/public-ipv4)
PRIVATE_IP=$(curl -sf -H "X-aws-ec2-metadata-token: $TOKEN" \
    http://169.254.169.254/latest/meta-data/local-ipv4)
echo "   public $PUBLIC_IP, private $PRIVATE_IP"

echo "== 3/4 Shared secret and URLs in .env"
# Make sure .env ends with a newline before appending
[ -n "$(tail -c1 .env)" ] && echo >> .env
if grep -q '^TURN_SECRET=' .env; then
    SECRET=$(grep '^TURN_SECRET=' .env | cut -d= -f2-)
else
    SECRET=$(openssl rand -hex 32)
    echo "TURN_SECRET=$SECRET" >> .env
fi
if ! grep -q '^TURN_URLS=' .env; then
    echo "TURN_URLS=turn:$DOMAIN:3478?transport=udp,turn:$DOMAIN:3478?transport=tcp" >> .env
fi
chown ubuntu:ubuntu .env
chmod 600 .env

echo "== 4/4 Configure and start coturn"
cat > /etc/turnserver.conf <<EOF
# Managed by deploy/setup_turn.sh — edit that script, not this file.
listening-port=3478
listening-ip=$PRIVATE_IP
relay-ip=$PRIVATE_IP
external-ip=$PUBLIC_IP/$PRIVATE_IP
min-port=$MIN_PORT
max-port=$MAX_PORT

realm=glysmork.com
server-name=$DOMAIN
use-auth-secret
static-auth-secret=$SECRET
fingerprint
stale-nonce=600

# Plain TURN only (no TLS listener); the media itself is always encrypted by WebRTC.
no-tls
no-dtls
no-cli

# Limits so a leaked login can't eat the server's bandwidth
user-quota=12
total-quota=400
max-bps=4000000

# Never relay into private / internal networks (protects this server and AWS metadata)
no-multicast-peers
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.0.0.0-192.0.0.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=198.18.0.0-198.19.255.255
denied-peer-ip=240.0.0.0-255.255.255.255

syslog
simple-log
EOF
chmod 640 /etc/turnserver.conf
chown root:turnserver /etc/turnserver.conf 2>/dev/null || true

# Older Ubuntu packages only start coturn when this flag is set
if [ -f /etc/default/coturn ]; then
    sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn
fi

systemctl enable coturn >/dev/null 2>&1
systemctl restart coturn
sleep 2
systemctl is-active coturn

# Reload the API so it starts handing out TURN logins
systemctl restart glysmork-api
systemctl is-active glysmork-api
echo "TURN ready: turn:$DOMAIN:3478 (udp+tcp), relay ports $MIN_PORT-$MAX_PORT"
