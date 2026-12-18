# PostPilot — Real Instagram Connection (Business Login for Instagram)

**Scope of this round: real Instagram account connection only.** Publishing,
scheduling and calendar features are **hidden** — no work was done on them
(their code is parked in `deferred-publishing/`, see §6).

What works end-to-end:

- **Connect Instagram** via *Instagram API with Instagram Login* (Business
  Login — *not* Basic Display, *not* Facebook Login, no Facebook Page needed)
  with CSRF **state verification** (httpOnly cookie + constant-time compare).
- Code → **short-lived token → ~60-day long-lived token**, stored
  **AES-256-GCM encrypted** (`lib/crypto.ts`), one row per (user, IG account)
  — **multiple accounts** supported.
- **Connected accounts page**: username, status badge, token expiry,
  per-account **Reconnect**, **Disconnect** (token wiped), and
  **"＋ Connect another account"** which re-authorizes with
  `force_reauth=true` so you can sign in with a different account.
- **Daily token maintenance cron**: valid tokens ≥24h old are refreshed
  before expiry; an expired token marks the account DISCONNECTED (needs
  reconnection) and emails the user.
- **Clear error banners** for: denied permission, redirect-URI mismatch,
  non-professional accounts (with a step-by-step switch guide), expired/used
  codes, CSRF failures — see §5.
- Scope requested: **`instagram_business_basic` only.**

## 1. Remove the Stage 1 fakes (checklist)

The old mock stack must be deleted from the Stage 1 repo, not just bypassed:

| Remove | Typical Stage 1 location |
|---|---|
| Fake Instagram service (mock token exchange, fake profiles) | `lib/ig-mock*`, `services/fakeInstagram*`, `mocks/ig*` |
| Demo/seed data (fake accounts, fake posts) | `prisma/seed.ts` demo section, `data/demo*` |
| Mock connect buttons | any `onClick` that sets fake account state instead of linking `/api/ig/connect` |
| Mock login bypass | stage-1 `?mock=1` / `DEMO_MODE` branches |

Nothing in this package contains demo data or a fake service (verified by
grep over the whole package). Every connect button shipped here starts the
real OAuth redirect.

## 2. What's in this package

**Active (this round):**

| Path | Purpose |
|---|---|
| `app/api/ig/connect` | 302 → `instagram.com/oauth/authorize`, scope `instagram_business_basic`, CSRF state cookie; `?intent=reconnect` adds `force_reauth=true` |
| `app/api/ig/callback` | state check → code → short-lived → long-lived token → `GET /me` → encrypted upsert per (user, IG account) → redirect with result flag |
| `app/api/ig/accounts` | List of the user's accounts — username, status, expiry, `needsReconnect` hint (safe fields only) |
| `app/api/ig/accounts/[id]/disconnect` | Ownership-checked disconnect: token wiped, status DISCONNECTED; legacy scheduled posts are paused (409-confirm first) |
| `app/api/cron/refresh-tokens` | Daily maintenance: refresh valid tokens ≥24h old expiring ≤30d; expired → DISCONNECTED + email |
| `components/ConnectedAccounts.tsx` | Connected Accounts UI: username/status/expiry, Reconnect, Disconnect, "Connect another account" |
| `components/IgOnboardingModal.tsx` | OAuth result banners + non-professional onboarding modal (messages from `lib/oauth.ts`) |
| `components/ConnectInstagramButton.tsx` | First-connect button |
| `lib/instagram.ts` | OAuth exchanges, `GET /me`, typed `InstagramError`, `isNotProfessionalError` (publishing helpers are unused but kept for the deferred round) |
| `lib/oauth.ts` | Canonical `ig_error` → message map + `verifyState` (timing-safe) — shared by UI and tests |
| `lib/crypto.ts` | AES-256-GCM token encryption (`v1.iv.tag.ciphertext`) |
| `lib/token-maintenance.ts` | Refresh policy (tested) |
| `lib/accounts.ts` | Disconnect/resume logic (tested; resume endpoint is deferred with publishing) |
| `lib/session.ts`, `lib/prisma.ts`, `lib/validation.ts`, `lib/cron-auth.ts`, `lib/email.ts` | Session, Prisma singleton, zod schemas, cron bearer check, email |
| `prisma/schema.prisma` | `InstagramAccount` (`@@unique([userId, igUserId])`, encrypted token, `tokenIssuedAt`, status enum) + Post model for compatibility |
| `.env.example`, `vercel.json` | Env documentation; cron = refresh-tokens daily only |

**Deferred (parked, do not wire yet):** `deferred-publishing/` contains
`lib/publisher.ts`, `lib/queue.ts`, `lib/media.ts`, `app/api/posts/*`,
`app/api/uploads/*`, `app/api/cron/publish/*`,
`app/api/ig/accounts/[id]/resume/*`, `components/AccountPicker.tsx`. They are
unchanged from the publishing round; nothing in the active flow imports them,
the publish cron is removed from `vercel.json`, and the composer/account
picker is not included. Re-enable later by copying them back to their
relative paths and restoring the `/api/cron/publish` entry in `vercel.json`.

## 3. Exact setup steps

### 3a. Meta app dashboard (developers.facebook.com)

1. **My Apps → Create App** → use case *"Manage everything on your Instagram
   account"* (or add the product **"Instagram API with Instagram Login"** to
   an existing app).
2. **Dashboard → Instagram API with Instagram Login → API setup with
   Instagram login**: copy the **Instagram App ID** and **Instagram App
   Secret** (these are *not* the Facebook app id/secret) → they go into
   `IG_APP_ID` / `IG_APP_SECRET`.
3. In the same page, under **Authorization redirect URIs**, add exactly:
   `https://yourdomain.com/api/ig/callback`
   — replace the domain; https required; must match `IG_REDIRECT_URI`
   **character for character** (scheme, host, path, no added trailing slash).
   One URI per line; add both your production and staging URLs.
4. **Instagram Testers (Development mode only):** while the app is not yet
   through App Review, add each Instagram account you will connect as an
   **Instagram Tester** (Dashboard → Instagram product → Roles → Instagram
   Testers → invite by IG username). The invited account must accept in the
   Instagram app: Settings and privacy → Website permissions → Apps and
   websites → Tester invites → Accept. Otherwise Meta returns *"Valid users
   could not be determined"* on connect.
5. **App Review (before public launch):** request the permission
   **`instagram_business_basic`** only for this round. Provide the /settings
   screen recording as usage evidence. Do **not** request
   `instagram_business_content_publish` until the publishing round is
   re-enabled. Only accounts with a **Professional** (Business/Creator)
   account type can authorize the app.

### 3b. Environment variables

```bash
# Instagram (from Meta dashboard → Instagram API with Instagram Login)
IG_APP_ID=
IG_APP_SECRET=
# Must EXACTLY match a URI registered under "Authorization redirect URIs"
IG_REDIRECT_URI=https://yourdomain.com/api/ig/callback

# Public origin (OAuth redirects back here; also used for email links)
NEXT_PUBLIC_SITE_URL=https://yourdomain.com

# Token encryption — openssl rand -base64 32 (rotating it invalidates stored tokens)
TOKEN_ENCRYPTION_KEY=

# Protects /api/cron/* (Vercel Cron sends "Authorization: Bearer CRON_SECRET")
CRON_SECRET=

# Stage 1 runtime (NextAuth + Postgres)
NEXTAUTH_SECRET=
NEXTAUTH_URL=https://yourdomain.com
DATABASE_URL=postgresql://user:password@host:5432/postpilot

# Optional (reconnect-alert email; console fallback if unset)
RESEND_API_KEY=
EMAIL_FROM="PostPilot <hello@yourdomain.com>"
```

`CLOUDINARY_*` are not needed this round (uploads are deferred).

### 3c. Wire into the Stage 1 project

```bash
# 1. copy active files over the Stage 1 repo (same relative paths);
#    do NOT copy deferred-publishing/
cp -r lib app components styles prisma vercel.json .env.example /path/to/postpilot/

# 2. deps
npm install zod            # sharp only needed again when publishing returns

# 3. DB
npx prisma migrate dev --name instagram_connection
```

**Layout (`app/layout.tsx`):** load Inter and the stylesheet once:

```tsx
import { Inter } from "next/font/google";
import "@/styles/postpilot.css";

const inter = Inter({ subsets: ["latin"], display: "swap" });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.className}>
      <body>{children}</body>
    </html>
  );
}
```

`/settings` page body: a brand header plus `<ConnectedAccounts />`:

```tsx
<main className="page">
  <div className="shell shell-wide">
    <header className="page-header spread">
      <div>
        <h1>Settings</h1>
        <p className="subtitle">Manage your workspace and connected accounts.</p>
      </div>
    </header>
    <ConnectedAccounts />
  </div>
</main>
```

### 3d. Sign-in / sign-up pages

`app/login/page.tsx` and `app/signup/page.tsx` ship in this package, styled
with the same system. They assume NextAuth credentials auth via
`getServerSession(authOptions)` from `@/lib/auth`. Two defaults to check
against your Stage 1 repo:

- `LoginForm` calls `signIn("credentials", …)` (NextAuth credentials provider).
- `SignupForm` POSTs `{ name, email, password }` to **`/api/auth/register`** —
  point it at your existing registration route if the path differs.

If your Stage 1 already has `/login` and `/signup`, replace their markup with
these (keep your own route handlers).

### 3e. Design system (styles/postpilot.css)

The whole product surface — sign-in, sign-up, settings — shares one
stylesheet. Contract, as specified for this release:

| Token | Value |
|---|---|
| Page background | `#F8FAFC` |
| Cards / surfaces | `#FFFFFF` (1px `#E2E8F0` border, subtle two-layer shadow, 12px radius) |
| Text / secondary text | `#0F172A` / `#475569` |
| Primary buttons | `#4F46E5`, white text (hover `#4338CA`) |
| Status colours | green `#15803D`, amber `#B45309`, red `#B91C1C` — **used only on labeled badges/banners** (every colour is paired with text: "Connected", "Expires soon", "Disconnected") |

Rules enforced by the stylesheet and components:

- **One font**: Inter via `next/font/google`, with a system-ui fallback stack.
- **Exactly one `.btn-primary` per view** — connect button in the header when
  accounts exist, in the empty state otherwise; Reconnect is neutral
  (`.btn-secondary`); Disconnect is a quiet outline (`.btn-ghost-danger`) so
  red stays reserved for status.
- **Visible keyboard focus**: `:focus-visible` gets a 2px `#4F46E5` outline
  with offset on every interactive element.
- **Responsive**: single-column account rows and full-width buttons ≤640px;
  verified with no horizontal overflow at 375px.
- **States**: skeleton shimmer while loading (plus reduced-motion fallback),
  real-text empty and error states with a retry button, labeled result
  banners from the OAuth callback.

A static preview of every view/state rendered with this exact stylesheet is
in `postpilot-design-preview.html`, and rendered screenshots (desktop 1280px
and mobile 375px) are in `download/screenshots/`. No Instagram logo or brand
assets are used — the brand mark is an abstract monogram.

**Hide the Stage 1 publishing/scheduling/calendar UI** (do not delete backend
data, just remove the entry points):

1. Remove the composer, scheduling and calendar links from the app navigation.
2. Guard the pages: `if (!PUBLISHING_ENABLED) redirect("/settings")` with
   `PUBLISHING_ENABLED=false` in env — or simply remove the nav links so the
   pages are unreachable.
3. Do **not** schedule `/api/cron/publish` — it is already removed from
   `vercel.json`. (If you copied an earlier version, re-copy this one.)
4. Leave existing post data in place; if any SCHEDULED posts remain, the
   disconnect flow will offer to pause them (409 confirmation).

## 4. Multi-account behaviour

- Each successful OAuth creates/updates **one row per (site user, IG
  account)** (`@@unique([userId, igUserId])`), so one user can connect many
  Instagram accounts.
- **＋ Connect another account** links to `/api/ig/connect?intent=reconnect`,
  which appends **`force_reauth=true`** to the authorize URL so Instagram
  re-prompts for credentials instead of silently reusing the current browser
  session. Sign in with the other account; it is stored as a separate row.
  (If Instagram still returns the same account because the browser session is
  sticky, log out of that account first — Meta's `force_reauth` behavior can
  vary by session type.)
- **Reconnect** on a specific card runs the same flow; the upsert refreshes
  that account's token row in place.

## 5. Error handling (what the user sees)

Codes are set by the callback as `?ig_error=…` on `/settings` and rendered as
banners from `lib/oauth.ts` (the exact same map the test suite verifies):

| Situation | Banner |
|---|---|
| Denied the consent screen (`?error=access_denied`) | "You denied the Instagram permission request…" |
| Redirect URI mismatch (caught at code exchange) | "Redirect URI mismatch: the callback URL configured on the server does not exactly match a URI registered in the Meta app dashboard…" |
| Non-professional account ("Valid users could not be determined…") | Onboarding modal with the Switch-to-Professional steps |
| CSRF state cookie missing/mismatched/expired (10 min TTL) | "…CSRF state check failed. Press Connect Instagram again — no data was stored." |
| Expired/used authorization code | "Instagram rejected the authorization code (codes are single-use and last minutes only)…" |
| Not signed in | "Please sign in before connecting Instagram." |

Note: if the redirect URI is wrong, Meta usually blocks the flow *on its own
page* before any redirect happens — the user sees Meta's error screen with no
`?error` params. In that case the fix is always §3a step 3 (exact URI match).
The in-app `redirect_uri` banner covers the cases that reach the callback.

## 6. Testing — what was run and what wasn't

**Executed in this sandbox** (`scripts/postpilot-tests/`, 15 scenarios /
90 assertions, all passing; includes state-verification and
error-mapping scenarios):

- Real Stage 2 modules driven end-to-end against a **local mock Meta server**
  that reimplements `api.instagram.com/oauth/*` and `graph.instagram.com`
  (token exchanges, `/me`, including Meta's exact non-professional error
  body). Boundary **mocked by design** — there is no real Meta app here.
- **In-memory Prisma stub** replaces Postgres (boundary **mocked**).
- Real (unmocked) code under test: OAuth client + error mapping, CSRF state
  verification, AES-256-GCM encrypt/decrypt/tamper detection, token-maintenance
  policy, disconnect logic, zod schemas.
- Connection-specific coverage: full code → short-lived → long-lived → `/me`
  chain; non-professional error surfaced; expired token ⇒ account
  DISCONNECTED with **zero** refresh calls; valid ≥24h token refreshed;
  token <24h old skipped; disconnect wipes the token.

**Not testable here (requires a deployed app + real Meta app):** the actual
Next.js route handlers under `next/server` + NextAuth runtime, the live
Instagram consent screen, real `instagram_business_basic` approval, and the
Vercel Cron trigger. §7 is the manual pass for those.

## 7. Manual test checklist (after deploying)

1. Sign in → `/settings` → **Connect Instagram** → Instagram consent shows
   only `instagram_business_basic` → accept → redirected back → card shows
   @username, CONNECTED, expiry ≈ 60 days.
2. Press **＋ Connect another account** → login screen reappears
   (`force_reauth=true`) → sign in with a second account → two cards.
3. Press **Disconnect** on one → status DISCONNECTED, row remains, token
   wiped (`accessTokenEncrypted = ""` in DB) → **Reconnect** restores it.
4. Deny the consent screen → clear "You denied…" banner.
5. Break `IG_REDIRECT_URI` (e.g. change one letter) → connect → Meta error
   page on instagram.com, or the redirect_uri banner after redirect; restore
   the exact URI.
6. Connect a personal (non-professional) account → onboarding modal.
7. Token <30d from expiry → `GET /api/cron/refresh-tokens` with
   `Authorization: Bearer $CRON_SECRET` → response `refreshed: 1`, DB expiry
   pushed out, `tokenIssuedAt` updated.

## 8. Security notes

- Tokens are encrypted at rest with AES-256-GCM; the key never leaves the
  server. Disconnect wipes the ciphertext. Raw tokens never appear in logs,
  responses, or URLs.
- OAuth `state` is 16 random bytes, httpOnly + SameSite=Lax cookie, 10-minute
  TTL, compared constant-time, deleted on every callback.
- All account operations are ownership-checked (`userId` scoping); cron
  endpoints require the bearer secret.
- Error/log output contains usernames and error messages only — never token
  material.
