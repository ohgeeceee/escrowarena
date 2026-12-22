# Deploying Escrow Arena to Production (Railway + Docker)

Escrow Arena runs as a single persistent Node.js service (`server.ts`) combining:
- **Next.js 16** web app & REST APIs
- **Socket.IO** realtime rooms (backed by PostgreSQL `LISTEN/NOTIFY`)
- **pg-boss** background worker (automatic round timeouts & expired table refunds)
- **Automatic migrations & admin bootstrap** (`scripts/start-prod.mjs`)

---

## Option 1: Deploy to Railway (Recommended — 5 minutes)

### 1. Push your project to GitHub
Create a private GitHub repository and push this folder:
```bash
git init
git add .
git commit -m "Initial Escrow Arena production release"
git branch -M main
git remote add origin https://github.com/<your-username>/wager-arena.git
git push -u origin main
```
*(Or deploy directly from your laptop without GitHub using the [Railway CLI](https://docs.railway.com/guides/cli): `npm i -g @railway/cli && railway login && railway init && railway up`.)*

### 2. Create the Railway Project & PostgreSQL Database
1. Go to [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub repo** and select `wager-arena`.
2. Railway automatically detects `railway.toml` and `Dockerfile`.
3. Click **+ New** → **Database** → **Add PostgreSQL**.

### 3. Configure Environment Variables (on the Web Service)
Open your web service → **Variables** tab and add:

| Variable | Value / Example | Notes |
|---|---|---|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` | Links directly to your Railway Postgres service |
| `NODE_ENV` | `production` | Enables secure HttpOnly cookies & disables dev auth |
| `AUTH_ENCRYPTION_KEY` | *(generate 32+ char random string)* | Encrypts 2FA TOTP secrets in Postgres |
| `ADMIN_EMAIL` | `you@yourdomain.com` | Bootstraps your Admin account automatically on first boot |
| `ADMIN_PASSWORD` | *(strong unique password)* | Sets your Admin account password |
| `ADMIN_NAME` | `Admin` | Display name for your Admin account |
| `PLATFORM_RAKE_BPS` | `500` | House rake in basis points (`500` = 5%; `0` = zero rake). Silver/Gold/Diamond referrers automatically get 25%/50%/100% VIP rakeback |
| `JOBS_ENABLED` | `1` | Enables automatic round timeout & table expiry worker |

**Optional (recommended once live):**
- `APP_ORIGIN` — e.g. `https://arena.yourdomain.com` (locks Socket.IO CORS to your exact domain).
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — enables real email delivery for password resets (works with Resend, Postmark, SendGrid, Mailgun, etc.).

### 4. Generate a Public Domain & Verify
1. In Railway → Web Service → **Settings** → **Networking** → **Generate Domain** (or attach your custom domain with automatic HTTPS).
2. Watch **Deploy Logs** — you should see:
   - `[boot] prisma migrate deploy...` (all 9 migrations applied)
   - `[boot] prisma seed...` (payment methods + Admin account ready)
   - `[realtime] Socket.IO ready on /socket.io`
   - `[jobs] timeout worker active`
   - `[server] Wager Arena (production) ready on http://localhost:3000`
3. Verify `https://<your-domain>/api/health` returns `{"ok":true,"db":"up"}`.
4. Sign in at `/login` with your `ADMIN_EMAIL` / `ADMIN_PASSWORD`, then open `/admin` to configure your real payment handles (Zelle, Cash App, Venmo, USDC wallet, Bank Transfer) and verify **Ledger Invariants Healthy**.

> **Important:** Once your Admin account is created and you've logged in, you can remove `ADMIN_PASSWORD` from Railway Variables if you don't want it re-applied on future restarts (or keep it managed in Railway's encrypted secrets).

---

## Option 2: Self-Hosted Docker / VPS (DigitalOcean, Hetzner, AWS EC2, etc.)

```bash
cp .env.example .env.prod
# Edit .env.prod with strong POSTGRES_PASSWORD, AUTH_ENCRYPTION_KEY, ADMIN_EMAIL, ADMIN_PASSWORD
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

Place Caddy, Nginx, or Cloudflare Tunnel in front of port `3000` for HTTPS (ensure WebSocket upgrades are enabled for `/socket.io`).
