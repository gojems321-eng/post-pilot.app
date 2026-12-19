# Deploying PostPilot for free — Vercel + Neon, step by step

This guide gets you a **permanent free home** for the app: stable HTTPS
address (for Instagram's OAuth callback), a **managed Postgres database
that survives restarts**, and secrets that **stay stable** because you enter
them once, privately, in the Vercel dashboard.

**Why this stack** (verified limits, sources at the bottom):

| | Free tier | Good for PostPilot? |
|---|---|---|
| **Vercel (Hobby)** | Free forever · 100 GB transfer/mo · 1M function invocations/mo · functions ≤300 s · 100 deployments/day · daily cron jobs allowed (max 2, once per day each) | ✅ Native Next.js hosting, stable `*.vercel.app` HTTPS + free custom domains |
| **Neon (Free)** | Free forever · 1 GB storage per project · 100 compute-hours/mo · scales to zero when idle, wakes automatically on a connection | ✅ Permanent Postgres; the app is tiny (≪1 GB) and the daily cron wakes it |
| ~~Render (free)~~ | Free web service sleeps after 15 min; **free Postgres expires after 30 days** | ❌ Database would be deleted |
| ~~ZCode Sites~~ | Temporary storage, data lost on restart | ❌ What you rejected |

Note: Vercel Hobby is intended for personal, non-commercial projects — check
their fair-use policy if this ever becomes a business.

---

## Step 1 — Put the code on GitHub

1. Create a free account at github.com, then click **New repository** → name
   it `postpilot` → choose **Private** → **Create repository** (don't add a
   README).
2. In a terminal, inside the `postpilot-app` folder:

```bash
git init
git add -A
git commit -m "PostPilot: real auth + Instagram connection"
git branch -M main
git remote add origin https://github.com/<your-username>/postpilot.git
git push -u origin main
```

You'll know it worked: the files appear on the GitHub page.

## Step 2 — Create the free Neon database

1. Sign up at neon.com (free, GitHub login works).
2. Click **New Project** → name it `postpilot` → leave the Postgres version
   as default → **Create**.
3. On the project dashboard find **Connection Details**. Neon shows two
   strings — copy BOTH somewhere private (e.g. a password manager):
   - **Pooled connection** (host contains `-pooler`) — the app uses this.
   - **Direct connection** (no `-pooler`) — used once in Step 3 for
     migrations. It looks like:
     `postgresql://user:password@ep-xyz-pooler.region.aws.neon.tech/neondb`

You'll know it worked: Neon shows "Project created" and the two strings.

## Step 3 — Create the tables in Neon

The repo ships with the PostgreSQL schema already active
(`prisma/schema.prisma`), and every Vercel build creates/syncs the tables
automatically (`prisma db push` runs as part of the build). You only need to
create them once locally so Step 2's strings are proven correct:

```bash
npx prisma db push
# paste the DIRECT (non-pooler) Neon string when it asks,
# or: DATABASE_URL="postgresql://...@ep-xyz...neondb" npx prisma db push
```

You'll know it worked: `prisma db push` prints "Your database is now in
sync", and Neon's Table editor shows the User / InstagramAccount tables.

## Step 4 — First deploy on Vercel (get your HTTPS domain)

1. Sign up at vercel.com **with GitHub** (this lets Vercel read the repo).
2. **Add New… → Project** → import `postpilot` → leave everything default →
   **Deploy**. It auto-detects Next.js.
3. When it finishes, Vercel shows your permanent address:
   `https://<project-name>.vercel.app` — copy it. You can add your own
   domain later (Project → Settings → Domains, free on Hobby).

The first deploy may show a build warning about missing env vars — that's
fine; you add them in Step 6 and redeploy in Step 7.

## Step 5 — Generate the three secrets (once, keep forever)

Run in a terminal and save the results in your password manager:

```bash
openssl rand -base64 32   # → NEXTAUTH_SECRET
openssl rand -base64 32   # → TOKEN_ENCRYPTION_KEY
openssl rand -hex 16      # → CRON_SECRET
```

**Stability rules:**
- `TOKEN_ENCRYPTION_KEY` must **never change** after real Instagram accounts
  are connected — rotating it makes every stored token unreadable and users
  must reconnect.
- `NEXTAUTH_SECRET` stays stable so sign-in sessions survive deploys.
- These secrets are yours alone; never commit them to git (`.env` is
  already git-ignored) and never paste them into a chat or a screenshot.

## Step 6 — Enter the environment variables (privately)

Vercel → your project → **Settings → Environment Variables**. Add each row
below with the value in the right column, for **Production** (and Preview).
Values saved here are encrypted at rest by Vercel, never shown in build
logs, and never stored in your repository — this is exactly "entering them
privately".

| Name | Value |
|---|---|
| `DATABASE_URL` | Neon **pooled** string, add `?sslmode=require` if not present |
| `NEXTAUTH_URL` | `https://<your-project>.vercel.app` |
| `NEXT_PUBLIC_SITE_URL` | `https://<your-project>.vercel.app` |
| `IG_REDIRECT_URI` | `https://<your-project>.vercel.app/api/ig/callback` |
| `NEXTAUTH_SECRET` | generated in Step 5 |
| `TOKEN_ENCRYPTION_KEY` | generated in Step 5 |
| `CRON_SECRET` | generated in Step 5 |
| `META_APP_ID` / `META_APP_SECRET` | from your Meta app, Settings → Basic (Step 8) — leave empty until then |
| `IG_CONFIG_ID` | from the Unified Login configuration (Step 8) |
| `RESEND_API_KEY` / `EMAIL_FROM` | optional reconnect-alert emails |
| `SIGNUPS_ENABLED` | set to `false` AFTER your own account exists — closes public sign-up (existing users unaffected) |

## Step 7 — Redeploy and confirm it works

Project → **Deployments** → ⋯ on the newest → **Redeploy** (env vars only
apply to new deployments). When it's ready:

1. Open `https://<your-project>.vercel.app` → you should see the sign-in
   page.
2. **Create one** → make your account → you land on Settings → Connected
   accounts. Sign out and back in — it must remember you.

## Step 8 — Register the callback URL in the Meta app

Same setup as the main README §2, now with the real URL:

1. developers.facebook.com → your app → **App settings → Basic** → put
   `IG_APP_ID` / `IG_APP_SECRET` into the Vercel env vars from Step 6.
2. **Authorization redirect URIs** → add
   `https://<your-project>.vercel.app/api/ig/callback` — exactly the same
   value as `IG_REDIRECT_URI`.
3. **App roles** → add your Instagram account as a tester (needed while the
   app is in Development mode) and accept the invite on Instagram.
4. Redeploy once more after adding the Meta vars.

## Step 9 — The daily token-refresh cron

Already configured: `vercel.json` schedules
`POST-free GET /api/cron/refresh-tokens` once per day at 03:00 UTC
(`0 3 * * *`). Vercel Hobby allows exactly this (max 2 cron jobs, once per
day). The route checks `Authorization: Bearer <CRON_SECRET>` — set in
Step 6 — so only Vercel can trigger it. Check it ran: Vercel → project →
**Cron Jobs** tab shows the last run status.

## Step 10 — Connect a real Instagram account

On the live site: Settings → **Connect Instagram** → Instagram's consent
screen (must be logged in as a **professional** Business/Creator account
that is a tester of your Meta app) → back on Settings, the account shows
**Connected** with a 60-day token, encrypted at rest. The daily cron
extends tokens older than 24 h.

---

## Troubleshooting

- **Redirected back to /login after signing in** → `NEXTAUTH_URL` doesn't
  match the address in the browser. Fix in Step 6's table, redeploy.
- **"Incorrect email or password" with no account yet** → there are no demo
  accounts; create one via "Create one".
- **500 on /api/ig/connect** → `IG_APP_ID`/`IG_REDIRECT_URI` missing or the
  redirect URI isn't `https://`.
- **First request is slow sometimes** → Neon free "scales to zero" after
  ~5 min idle; the first connection wakes it (sub-second). The daily cron
  also keeps it warm once a day.
- **"Application error" after a new deploy** → hard-refresh the browser
  (Ctrl+Shift+R).

## Sources (checked December 2026)

- Vercel Hobby plan limits — vercel.com/docs/plans/hobby (100 GB transfer,
  1M invocations, 300 s functions, 100 deployments/day)
- Vercel cron jobs on Hobby: once per day, max 2 —
  vercel.com/docs/schedules/cron-jobs/usage-and-pricing
- Neon Free plan: 1 GB storage/project, 100 compute-hours/mo, 100 projects —
  neon.com/blog/how-to-make-the-most-of-neons-free-plan
- Render free Postgres expires after 30 days (why it was rejected) —
  render.com/docs/free
