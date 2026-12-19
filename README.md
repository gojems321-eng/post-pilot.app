# PostPilot — merged app (real Instagram connection, connection-only release)

Stage 1's mocked demo (`PostPilot.html`) has been **deleted** — this repo is
now a real Next.js app: real sign-up/login (NextAuth credentials + bcrypt,
PostgreSQL via Neon, rate-limited), and the "Instagram API with Unified
Login" OAuth flow (Facebook Login for Business, config_id) with state
verification, graph.facebook.com code exchange, Business Integration System
User tokens (never-expiring by default) and AES-256-GCM encrypted storage. Publishing, scheduling and calendar features are hidden (parked in
`download/postpilot-stage2/deferred-publishing/`) until the publishing round
is re-enabled.

---

## 1. Run it on your own computer (10 minutes)

You need: **Node.js 20 or newer** (nodejs.org → download the LTS installer).

```bash
cd postpilot-app
npm install                 # downloads the libraries
cp .env.example .env        # then fill in the values (see table below)
npx prisma db push          # creates the tables in Postgres
npm run build               # production build (also re-syncs the schema)
npm start                   # serves the app on http://localhost:3000
```

Open http://localhost:3000 — you'll be sent to the sign-in page. Click
"Create one", make your account, and you land on Settings → Connected
accounts. For local testing you can leave `META_APP_ID` / `META_APP_SECRET` /
`IG_CONFIG_ID` empty; the Connect button will then show a clear "not
configured" error instead of redirecting.

### Environment variables (`.env`)

| Variable | What it is | Where you get it |
|---|---|---|
| `DATABASE_URL` | Postgres connection string | Free database: neon.com → New Project → "Pooled connection" string. For local dev use your own Postgres |
| `NEXTAUTH_SECRET` | Random 32+ chars | Terminal: `openssl rand -base64 32` |
| `NEXTAUTH_URL` | Your site address | `http://localhost:3000` locally, `https://yourdomain.com` in production |
| `TOKEN_ENCRYPTION_KEY` | Random 32+ chars | `openssl rand -base64 32` — **losing this = all users must reconnect** |
| `META_APP_ID` / `META_APP_SECRET` | Meta app credentials (Settings → Basic) | Meta dashboard (step 2 below) |
| `IG_CONFIG_ID` | Unified Login configuration ID | App Dashboard → Use cases → Customize → API setup with Unified login → configuration |
| `IG_REDIRECT_URI` | Must **exactly** match the Meta app's redirect URI | `https://yourdomain.com/api/ig/callback` |
| `NEXT_PUBLIC_SITE_URL` | Your public origin | `https://yourdomain.com` |
| `CRON_SECRET` | Random string protecting `/api/cron/*` | `openssl rand -hex 16` |
| `RESEND_API_KEY`, `EMAIL_FROM` | Optional reconnect-alert emails | resend.com (leave empty to log to console) |

## 2. Meta dashboard setup (one-time, ~15 minutes)

1. Go to **developers.facebook.com** → **My Apps → Create App** → type
   "Business" (or "None") → name it "PostPilot".
2. In the app → **Add product** → add **Instagram** ("Instagram API with
   Instagram Login").
3. **App settings → Basic**: copy the **Instagram App ID** and **Instagram
   App Secret** (press Show) into your `.env`.
4. Still in **Basic → Authorization redirect URIs**: add
   `https://yourdomain.com/api/ig/callback` — character-for-character the
   same value as `IG_REDIRECT_URI` (https, no trailing slash mismatch).
5. **App roles → Roles → Add administrators/testers**: add the Instagram
   accounts you'll test with (required while the app is in Development
   mode; each tester must accept the invite at their Instagram settings).
6. When you're ready for anyone to connect: **App Review →** request the
   `instagram_business_basic` permission, then switch the app Live.
7. Only **professional** (Business/Creator) Instagram accounts can
   connect — personal accounts get a friendly "switch to professional"
   walkthrough in the app.

## 3. Deploy to the internet (beginner path)

### Option A — a small VPS (Ubuntu, full control, ~$5/month)

```bash
# 1. On your computer: copy the project to the server
scp -r postpilot-app user@your-server-ip:~/postpilot

# 2. On the server: install Node 20 LTS
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# 3. Set up and build
cd ~/postpilot && npm install
nano .env                 # paste your production values (table above)
npx prisma db push        # creates the SQLite file
npm run build

# 4. Keep it running forever (pm2 restarts it on crashes/reboots)
sudo npm install -g pm2
pm2 start "npm start" --name postpilot
pm2 save && pm2 startup   # follow the printed command

# 5. Daily token-refresh cron (also add CRON_SECRET to .env)
crontab -e   # add this line:
0 3 * * * curl -s -H "Authorization: Bearer YOUR_CRON_SECRET" https://yourdomain.com/api/cron/refresh-tokens
```

Then point DNS: an `A record` from `yourdomain.com` to your server IP, and
install **Caddy** for free automatic HTTPS:

```bash
sudo apt-get install -y caddy
# /etc/caddy/Caddyfile:
#   yourdomain.com {
#       reverse_proxy localhost:3000
#   }
sudo systemctl reload caddy
```

Caddy handles HTTPS certificates automatically — after this,
`https://yourdomain.com` is live and the Instagram redirect URI works.

**Back up the database**: with the Neon option there is nothing to back up
locally — export snapshots from the Neon console when you want a copy.

### Option B — managed platform (no server admin)

**Recommended (free): Vercel + Neon — see [README-DEPLOY-VERCEL.md](./README-DEPLOY-VERCEL.md)**
for the complete beginner step-by-step. The build script creates the
Postgres tables automatically on every deploy (`prisma db push` runs as part
of `npm run build`).

### Troubleshooting sign-in / sign-up

- **"Sign in / Create account" seems to do nothing or never leaves the page.**
  Check the server log first — if `/api/auth/*` returns 500, `NEXTAUTH_SECRET`
  is probably missing in `.env`. Add it (`openssl rand -base64 32`) and
  restart. After a successful sign-in the app does a full page navigation to
  `/settings` (deliberately a hard redirect so a stale client-side cache can
  never strand you on the login page).
- **"Application error: a client-side exception" after re-deploying.** The
  browser is holding page assets from the old build. Restart the server after
  every `npm run build` (`pm2 restart postpilot` or re-run `npm start`), then
  do a hard refresh in the browser (Ctrl+Shift+R / Cmd+Shift+R). Never
  rebuild while the server is running — stop it first.
- **Redirects back to /login right after signing in.** `NEXTAUTH_URL` must
  match the address you actually open in the browser (e.g. both
  `https://yourdomain.com`, or both `http://localhost:3000`).
- **"Incorrect email or password" on a fresh install.** There are no demo
  accounts — create one via "Create one" on the sign-in page.

## 4. What's in the box

- `app/api/auth/register` + NextAuth credentials provider — real accounts,
  bcrypt-hashed passwords, no demo users
- `app/api/ig/*` — connect (state cookie + `instagram_business_basic`
  only), callback (state check → code exchange → Business Integration System User token → encrypted
  at rest), accounts list, per-account disconnect
- `app/api/cron/refresh-tokens` — extends tokens older than 24h, marks
  expiring accounts, emails alerts
- `components/` — Connected Accounts UI (loading/empty/error states,
  labeled status badges, mobile-friendly, keyboard accessible)
- `styles/postpilot.css` — the design system (Inter, #F8FAFC/#4F46E5
  palette, status colors with text labels)

Details on the connection logic and the test suite (15 scenarios / 90
assertions, all passing): see `README-STAGE2.md`.
