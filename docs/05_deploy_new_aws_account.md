# Deploying Glysmork to a new AWS account

Use this when moving to a fresh AWS account. It uses the scripts already in `deploy/`.

## 0. Before you start: save what you can from the old account

If the old account can still be reached (even read-only), copy these first, because they cannot be recreated:

- **The database.** On the old server: `pg_dump -Fc chat > glysmork.dump` (Postgres) or copy `db.sqlite3` (SQLite). See `deploy/backup_postgres.sh` / `deploy/backup_sqlite.sh`.
- **Uploaded media.** The `media/` and `profile_pics/` folders.
- **The old `.env` file.** It holds your API keys and the `SECRET_KEY`.

If the account is closed and these are gone, you start with an empty database. Users will need to sign up again.

## 1. Set up the new AWS account safely

1. Create the account, then **turn on MFA for the root user** and stop using root.
2. In IAM, create an admin user for yourself (with MFA) and use that for daily work.
3. In **Billing → Budgets**, create a budget with an email alert (for example $10/month), so a surprise bill can't end this account too.
4. Choose one region and keep everything there (for example `ap-south-1`, Mumbai).

## 2. Launch the server

1. EC2 → Launch instance → **Ubuntu 22.04 or 24.04 LTS**.
2. Size: **t3.small** (2 GB RAM) at minimum. The Next.js build is memory-hungry, and t2/t3.micro tends to freeze during `npm run build`.
3. Storage: 20–30 GB gp3.
4. Security group: allow **22** (SSH, only from your own IP), **80** and **443** (from anywhere). Do **not** open 5432 (Postgres), 6379 (Redis) or 8000.
5. Create or download a key pair and keep it safe.
6. Allocate an **Elastic IP** and attach it to the instance, so the IP doesn't change on reboot.

## 3. Install the backend

```bash
ssh -i your-key.pem ubuntu@YOUR_ELASTIC_IP
git clone https://github.com/dishantmaithani/glysmork.git /home/ubuntu/chat
cd /home/ubuntu/chat
bash deploy/setup.sh
```

`setup.sh` installs Postgres, Redis, Nginx and Python packages. It creates the database with a **random password** and writes a starter `.env`.

Then open `/home/ubuntu/chat/.env` and add the rest of your keys:

| Variable | What it is |
|---|---|
| `GEMINI_API_KEY` | Google AI Studio key (embeddings) |
| `GROQ_API_KEY`, `GROQ_MODEL` | Groq key (query parsing, onboarding analysis) |
| `SECRET_KEY` | Reuse the old one if you have it, so old sessions/tokens keep working |
| `DEBUG` | `False` |
| `FRONTEND_URL`, `CSRF_TRUSTED_ORIGINS` | `https://www.glysmork.com` |
| `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` | Social login, only if used |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Payments, only if used |
| `STRIPE_*` | Payments, only if used |
| `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD` | Outgoing email |
| `USE_REDIS`, `REDIS_URL` | `True`, `redis://localhost:6379` |

Restart after editing: `sudo systemctl restart daphne`.

**Restore old data** (if you saved a dump):
```bash
pg_restore -d chat --no-owner -U chatuser -h localhost glysmork.dump
python manage.py migrate
```

**Re-embed profiles for the new matching** (one vector per interest):
```bash
source venv/bin/activate
python backfill_embeddings.py
```

## 4. Build and run the frontend

```bash
cd /home/ubuntu/chat/frontend
cat > .env.production <<EOF
NEXT_PUBLIC_API_URL=https://www.glysmork.com
NEXT_PUBLIC_ONBOARDING_URL=https://www.glysmork.com
NEXT_PUBLIC_GOOGLE_CLIENT_ID=...
NEXT_PUBLIC_FACEBOOK_APP_ID=...
NEXT_PUBLIC_RAZORPAY_KEY_ID=...
EOF
npm ci && npm run build
```

Run it with a process manager so it survives reboots. For example: `sudo npm i -g pm2 && pm2 start npm --name glysmork-web -- start && pm2 save && pm2 startup`.

Point Nginx at it using `deploy/glysmork_nginx.conf` (frontend on port 3000, API and websockets on 8000).

## 5. Point the domain and add HTTPS

1. At your domain registrar (or Route 53), set the **A records** for `glysmork.com` and `www.glysmork.com` to the new Elastic IP.
2. When DNS has updated, add a free certificate:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d glysmork.com -d www.glysmork.com
   ```
3. Update the OAuth redirect URLs in the Google and Facebook developer consoles if the domain changed.

## 6. Check it works

- `deploy/check_api.sh`, then open the site, sign up as a new user, finish onboarding and run a search.
- `sudo journalctl -u daphne -f` shows backend errors.
- Set up the daily database backup (`deploy/backup_postgres.sh` in cron) and copy the backups **off the server** (for example to S3). If this account has trouble, the data survives.
