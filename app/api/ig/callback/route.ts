import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { encryptToken } from "@/lib/crypto";
import { oauthCallbackSchema, oauthErrorSchema, zodMessage } from "@/lib/validation";
import {
  InstagramError,
  exchangeCodeForShortLivedToken,
  exchangeForLongLivedToken,
  getAccountInfo,
  isNotProfessionalError,
  isProfessionalAccount,
} from "@/lib/instagram";
import { verifyState } from "@/lib/oauth";

/**
 * GET /api/ig/callback
 * OAuth redirect target. Exchanges code → short-lived token → long-lived
 * token, fetches the account profile, stores the AES-256-GCM-encrypted token
 * and redirects back to /settings with a result flag. Raw tokens never touch
 * logs, responses, or the query string.
 */

const SETTINGS_BASE = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

function settingsRedirect(flag: string): NextResponse {
  const res = NextResponse.redirect(new URL(`/settings?${flag}`, SETTINGS_BASE));
  res.cookies.delete("ig_oauth_state");
  return res;
}

export async function GET(req: Request) {
  const user = await requireUser();
  if (!user) return settingsRedirect("ig_error=not_signed_in");

  const url = new URL(req.url);
  const params = Object.fromEntries(url.searchParams.entries());

  // 1. User denied the consent screen or Meta returned an error.
  if (params.error) {
    const parsed = oauthErrorSchema.safeParse(params);
    if (parsed.success && parsed.data.error === "access_denied") {
      return settingsRedirect("ig_error=access_denied");
    }
    console.warn("[ig:oauth] authorization error:", parsed.success ? parsed.data.error : "unknown");
    return settingsRedirect("ig_error=authorization_failed");
  }

  // 2. Validate the happy-path params.
  const parsed = oauthCallbackSchema.safeParse(params);
  if (!parsed.success) {
    console.warn("[ig:oauth] invalid callback params:", zodMessage(parsed.error));
    return settingsRedirect("ig_error=invalid_callback");
  }
  const { code, state } = parsed.data;

  // 3. CSRF: state must match the cookie set by /api/ig/connect.
  const cookieStore = await cookies();
  const expectedState = cookieStore.get("ig_oauth_state")?.value;
  if (!verifyState(expectedState, state)) {
    return settingsRedirect("ig_error=state_mismatch");
  }

  // 4. Exchange the code for a short-lived token.
  const redirectUri =
    process.env.IG_REDIRECT_URI ??
    `${process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXTAUTH_URL ?? ""}/api/ig/callback`;
  let shortLived;
  try {
    shortLived = await exchangeCodeForShortLivedToken(code, redirectUri);
  } catch (e) {
    if (e instanceof InstagramError) {
      console.error("[ig:oauth] code exchange failed:", e.message);
      // Meta validates the redirect_uri again during the exchange; a mismatch
      // between the server config and the Meta dashboard surfaces here.
      const msg = e.message.toLowerCase();
      if (msg.includes("redirect") || msg.includes("callback uri") || msg.includes("redirect_uri")) {
        return settingsRedirect("ig_error=redirect_uri");
      }
      // Non-professional accounts cannot use Instagram Login — the UI shows
      // an onboarding modal explaining how to switch the account type.
      if (isNotProfessionalError(e)) return settingsRedirect("ig_error=not_professional");
    } else {
      console.error("[ig:oauth] code exchange crashed:", e instanceof Error ? e.message : e);
    }
    return settingsRedirect("ig_error=exchange_failed");
  }

  // 5. Upgrade to a ~60-day long-lived token.
  let longLived;
  try {
    longLived = await exchangeForLongLivedToken(shortLived.accessToken);
  } catch (e) {
    console.error("[ig:oauth] long-lived exchange failed:", e instanceof Error ? e.message : e);
    return settingsRedirect("ig_error=exchange_failed");
  }

  // 6. Fetch the profile. If this fails the account is likely not professional.
  let profile;
  try {
    profile = await getAccountInfo(longLived.accessToken);
  } catch (e) {
    console.error("[ig:oauth] GET /me failed:", e instanceof Error ? e.message : e);
    if (isNotProfessionalError(e)) return settingsRedirect("ig_error=not_professional");
    return settingsRedirect("ig_error=profile_failed");
  }

  // 6b. Authoritative gate: the profile must report a professional account
  // type (BUSINESS / CREATOR / …). Personal accounts get an onboarding
  // message instead of a broken connected-account row.
  if (!isProfessionalAccount(profile.accountType)) {
    console.warn("[ig:oauth] non-professional account:", profile.accountType ?? "unknown");
    return settingsRedirect("ig_error=not_professional");
  }

  // 7. Persist — one row per IG account per user (multi-account). Re-adding
  // the same IG account simply refreshes its token row.
  const tokenExpiresAt = new Date(Date.now() + longLived.expiresIn * 1000);
  const accountData = {
    username: profile.username,
    accessTokenEncrypted: encryptToken(longLived.accessToken),
    tokenExpiresAt,
    isProfessional: true,
    status: "CONNECTED" as const,
    connectedAt: new Date(),
  };
  await prisma.instagramAccount.upsert({
    where: {
      userId_igUserId: { userId: user.id, igUserId: profile.igUserId },
    },
    update: accountData,
    create: { userId: user.id, igUserId: profile.igUserId, ...accountData },
  });

  return settingsRedirect("ig_connected=1");
}
