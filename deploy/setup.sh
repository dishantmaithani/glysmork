#!/bin/bash
# Set up a fresh Ubuntu 22.04/24.04 server as the Glysmork backend (api.glysmork.com).
# Matches the production layout:
#   code  /home/ubuntu/glysmork      venv  /home/ubuntu/venv
#   API   glysmork-api.service        (uvicorn, port 8000)
#   onboarding glysmork-onboarding.service (FastAPI, port 8081)
#   nginx deploy/glysmork_nginx.conf  (HTTPS via Let's Encrypt)
# The website itself (www.glysmork.com) is on Vercel, not on this server.
#
# Usage, on the server:
#   git clone https://github.com/dishantmaithani/glysmork.git /home/ubuntu/glysmork
#   cd /home/ubuntu/glysmork && bash deploy/setup.sh
set -e

PROJECT_DIR="/home/ubuntu/glysmork"
VENV="/home/ubuntu/venv"
DOMAIN="api.glysmork.com"
cd "$PROJECT_DIR"

echo "== 1/8 System packages"
sudo apt-get update
sudo apt-get install -y python3-venv python3-pip python3-dev libpq-dev build-essential \
    postgresql postgresql-contrib nginx redis-server git curl openssl \
    certbot python3-certbot-nginx
sudo systemctl enable --now redis-server postgresql

echo "== 2/8 Swap (keeps small servers from running out of memory)"
if ! swapon --show | grep -q /swapfile; then
    sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
    sudo mkswap /swapfile && sudo swapon /swapfile
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

echo "== 3/8 Python environment"
[ -d "$VENV" ] || python3 -m venv "$VENV"
"$VENV/bin/pip" install --upgrade pip
"$VENV/bin/pip" install -r requirements.txt -r onboarding_service/requirements.txt uvicorn psycopg2-binary

echo "== 4/8 Database"
# Random password per server. Reuse the one in .env if this script runs again.
if [ -f .env ] && grep -q '^DATABASE_URL=' .env; then
    DB_PASS=$(grep '^DATABASE_URL=' .env | sed -E 's#^DATABASE_URL=postgres://[^:]+:([^@]+)@.*#\1#')
else
    DB_PASS=$(openssl rand -hex 24)
fi
sudo -u postgres psql -tc "SELECT 1 FROM pg_roles WHERE rolname='chatuser'" | grep -q 1 || \
    sudo -u postgres psql -c "CREATE USER chatuser WITH PASSWORD '$DB_PASS';"
sudo -u postgres psql -tc "SELECT 1 FROM pg_database WHERE datname='chat'" | grep -q 1 || \
    sudo -u postgres psql -c "CREATE DATABASE chat OWNER chatuser;"

echo "== 5/8 .env"
if [ ! -f .env ]; then
    cat > .env <<EOF
DEBUG=False
SECRET_KEY=$(openssl rand -hex 32)
ALLOWED_HOSTS=$DOMAIN,localhost,127.0.0.1
DATABASE_URL=postgres://chatuser:$DB_PASS@localhost/chat
USE_REDIS=True
REDIS_URL=redis://localhost:6379
FRONTEND_URL=https://www.glysmork.com
CSRF_TRUSTED_ORIGINS=https://www.glysmork.com,https://glysmork.com,https://$DOMAIN
# Fill these in (see docs/05_deploy_new_aws_account.md):
GEMINI_API_KEY=
GROQ_API_KEY=
GROQ_MODEL=
EOF
    chmod 600 .env
    echo "   Created .env. Add your API keys to it before using the site."
else
    echo "   .env already exists, left as it is."
fi

echo "== 6/8 Django: migrate and static files"
set -a; . ./.env; set +a
"$VENV/bin/python" manage.py migrate --noinput
"$VENV/bin/python" manage.py collectstatic --noinput
mkdir -p media

echo "== 7/8 Services"
sudo cp deploy/glysmork-api.service deploy/glysmork-onboarding.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now glysmork-api glysmork-onboarding
sudo systemctl restart glysmork-api glysmork-onboarding

echo "== 8/8 Nginx and HTTPS"
sudo rm -f /etc/nginx/sites-enabled/default
SERVER_IP=$(curl -s https://checkip.amazonaws.com || true)
DNS_IP=$(getent hosts "$DOMAIN" | awk '{print $1}' | head -1)
if [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
    sudo cp deploy/glysmork_nginx.conf /etc/nginx/sites-available/glysmork
else
    # No certificate yet: serve plain HTTP first (the same routes, without the SSL lines)
    sed -e '/listen 443 ssl/,/ssl_dhparam/d' -e '/^server {$/,$!d' deploy/glysmork_nginx.conf \
        | awk 'BEGIN{n=0} /^server \{/{n++} n==1' \
        | sed -e "s#^}\$#    listen 80;\n}#" | sudo tee /etc/nginx/sites-available/glysmork >/dev/null
fi
sudo ln -sf /etc/nginx/sites-available/glysmork /etc/nginx/sites-enabled/glysmork
sudo nginx -t && sudo systemctl restart nginx

if [ ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
    if [ -n "$SERVER_IP" ] && [ "$SERVER_IP" = "$DNS_IP" ]; then
        sudo certbot --nginx -d "$DOMAIN" --redirect   # asks for your email and to accept Let's Encrypt's terms
    else
        echo
        echo "   HTTPS not set up yet: $DOMAIN points to '${DNS_IP:-nothing}', this server is '$SERVER_IP'."
        echo "   Point the DNS A record for $DOMAIN to $SERVER_IP, wait a few minutes, then run:"
        echo "   sudo certbot --nginx -d $DOMAIN --redirect"
    fi
fi

echo
echo "Done. Check:  curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8000/admin/login/"
echo "Logs:   sudo journalctl -u glysmork-api -f"
