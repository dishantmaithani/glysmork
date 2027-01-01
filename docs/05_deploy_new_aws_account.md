# Moving the Glysmork backend to a new AWS account

**What lives where**
- **www.glysmork.com** (the website, Next.js) is on **Vercel**. It does not move.
- **api.glysmork.com** (Django API, onboarding service, Postgres, Redis, uploaded photos) is on an **AWS EC2** server. This is what moves.

When the new server works, the only switch is pointing `api.glysmork.com` at its IP. The website keeps calling `https://api.glysmork.com` and doesn't need redeploying.

## 0. First: save the data from the old server (if it is still running)

If `https://api.glysmork.com/admin/login/` still loads, the old server is running and your data can be saved. Do this **before** anything else: once AWS stops the old account, the database is gone.

You need the old server's `.pem` key file. On your computer (Windows: PowerShell, Mac: Terminal):

```bash
ssh -i old-key.pem ubuntu@api.glysmork.com
# on the old server:
cd /home/ubuntu/glysmork
sudo -u postgres pg_dump -Fc chat > ~/glysmork.dump
tar czf ~/media.tgz media
cp .env ~/old.env
exit
# back on your computer: download all three
scp -i old-key.pem ubuntu@api.glysmork.com:~/glysmork.dump .
scp -i old-key.pem ubuntu@api.glysmork.com:~/media.tgz .
scp -i old-key.pem ubuntu@api.glysmork.com:~/old.env .
```

Keep `old.env` private: it holds your API keys and secret key.

If you can't SSH in (no key, or the server is down), you start with an empty database and users sign up again.

## 1. The new AWS account

1. Sign up at aws.amazon.com. You need a card and phone verification.
2. Turn on **MFA** for the root user. Then create an **IAM user** with admin rights for daily work.
3. **Billing → Budgets**: create a monthly budget (for example $15) with an email alert.
4. Choose region **Asia Pacific (Mumbai) ap-south-1** (top-right menu). Your users are in India, and the old server was in Stockholm.

## 2. Launch the server (EC2)

EC2 → **Launch instance**:
- **Name:** glysmork-api
- **Image:** Ubuntu Server 24.04 LTS
- **Type:** t3.small (2 GB). The script also adds 2 GB of swap.
- **Key pair:** create one, download the `.pem` and keep it safe.
- **Network:** allow SSH from **My IP**, plus HTTP and HTTPS from anywhere.
- **Storage:** 20 GB gp3.

Then **Elastic IPs → Allocate → Associate** it with the instance, so the IP never changes.

## 3. Install the backend

```bash
ssh -i new-key.pem ubuntu@NEW_ELASTIC_IP
git clone https://github.com/dishantmaithani/glysmork.git /home/ubuntu/glysmork
cd /home/ubuntu/glysmork
bash deploy/setup.sh
```

The script installs everything, creates the database with a random password, starts the API and onboarding service, and sets up nginx. Then:

1. **Add your keys:** `nano /home/ubuntu/glysmork/.env`. Copy the values from `old.env`: `GEMINI_API_KEY`, `GROQ_API_KEY`, `GROQ_MODEL`, the **`SECRET_KEY`** (keeps existing logins valid), plus any of `GOOGLE_CLIENT_ID`, `FACEBOOK_APP_*`, `RAZORPAY_*`, `STRIPE_*`, `EMAIL_*` you used.
2. **Restore the data** (if you saved it):
   ```bash
   # from your computer
   scp -i new-key.pem glysmork.dump media.tgz ubuntu@NEW_ELASTIC_IP:~
   # on the new server
   cd /home/ubuntu/glysmork
   sudo -u postgres pg_restore -d chat --no-owner --role=chatuser --clean --if-exists ~/glysmork.dump
   tar xzf ~/media.tgz
   set -a; . ./.env; set +a
   /home/ubuntu/venv/bin/python manage.py migrate
   /home/ubuntu/venv/bin/python backfill_embeddings.py
   ```
3. `sudo systemctl restart glysmork-api glysmork-onboarding`

## 4. Point api.glysmork.com at the new server

Where your domain's DNS is managed (it's on Vercel: **Vercel → Domains → glysmork.com → DNS records**, unless it's at your registrar), change the **A record for `api`** from the old IP to the **new Elastic IP**. Don't touch the `www` or root records: those are the website.

After a few minutes, on the server:
```bash
sudo certbot --nginx -d api.glysmork.com --redirect
```
It asks for your email and to accept Let's Encrypt's terms, then turns on HTTPS. It renews automatically.

## 5. Check it works

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://api.glysmork.com/admin/login/   # 200
sudo journalctl -u glysmork-api -n 50     # API logs
sudo journalctl -u glysmork-onboarding -n 50
```
Then on www.glysmork.com: log in, run a Smart Search, open a chat.

To test search with fake people and the real AI: `python manage.py seed_test_profiles --keep-online`, then `--delete` when done.

## 6. Don't lose data again

Add a daily backup that is copied **off the server**, for example to S3 in the new account (`deploy/backup_postgres.sh` in cron). If an account has trouble again, the data survives.

## Flood limits (run once on a new server)

```bash
cd /home/ubuntu/glysmork
bash deploy/harden_nginx.sh
```

This makes nginx refuse floods from a single address before they reach the app, drops very slow
requests sooner, and raises how many connections nginx can hold. It tests the new settings and
puts the old ones back by itself if anything is wrong. `bash deploy/harden_nginx.sh --undo`
removes it. Before switching Cloudflare on for `api.glysmork.com`, run
`bash deploy/harden_nginx.sh --cloudflare` so the server still sees each visitor's real address.
The per-account limits and daily caps are in `chat/limits.py` and need no setup.
