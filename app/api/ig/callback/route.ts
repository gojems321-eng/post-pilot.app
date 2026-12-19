import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { encryptToken } from "@/lib/crypto";
import { oauthCallbackSchema, oauthErrorSchema, zodMessage } from "@/lib/validation";
import {
  InstagramError,
  exchangeCodeForToken,
  getClientBusinessId,
  getAssignedInstagramAccounts,
} from "@/lib/instagram";
import { verifyState } from "@/lib/oauth";

/**
 * GET /api/ig/callback
 * OAuth redirect target for the Unified Login flow. Exchanges the code for a
 * Business Integration System User access token (SUAT) on
 * graph.facebook.com, resolves the client business ID and the Instagram
 * professional accounts shared during login, stores the AES-256-GCM-
 * encrypted token with businessId/configId and redirects back to /settings
 * with a result flag. Raw tokens never touch logs, responses, or the query
 * string.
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

  // 4. Exchange the code for the Business Integration System User token.
  const redirectUri =
    process.env.IG_REDIRECT_URI ??
    `${process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXTAUTH_URL ?? ""}/api/ig/callback`;
  let suat: string;
  try {
    const result = await exchangeCodeForToken(code, redirectUri);
    suat = result.accessToken;
  } catch (e) {
    if (e instanceof InstagramError) {
      console.error("[ig:oauth] code exchange failed:", e.message);
      // Meta validates the redirect_uri during the exchange; a mismatch
      // between the server config and the Meta dashboard surfaces here.
      const msg = e.message.toLowerCase();
      if (msg.includes("redirect") || msg.includes("callback uri") || msg.includes("redirect_uri")) {
        return settingsRedirect("ig_error=redirect_uri");
      }
    } else {
      console.error("[ig:oauth] code exchange crashed:", e instanceof Error ? e.message : e);
    }
    return settingsRedirect("ig_error=exchange_failed");
  }

  // 5. Resolve the client business ID (stored with the token; the token
  // management API requires it).
  let clientBusinessId: string;
  try {
    clientBusinessId = (await getClientBusinessId(suat)).clientBusinessId;
  } catch (e) {
    console.error("[ig:oauth] client_business_id lookup failed:", e instanceof Error ? e.message : e);
    return settingsRedirect("ig_error=profile_failed");
  }

  // 6. List the Instagram professional accounts shared during login. With
  // Unified Login only professional accounts can be shared, so an empty
  // list means the login flow was completed without sharing an account.
  let accounts;
  try {
    accounts = await getAssignedInstagramAccounts(suat);
  } catch (e) {
    console.error("[ig:oauth] assigned_instagram_accounts failed:", e instanceof Error ? e.message : e);
    return settingsRedirect("ig_error=profile_failed");
  }
  if (accounts.length === 0) {
    console.warn("[ig:oauth] no Instagram accounts shared in the Unified Login flow");
    return settingsRedirect("ig_error=no_accounts");
  }

  // 7. Persist — one row per IG account per user (multi-account). Re-adding
  // the same IG account simply refreshes its token row. SUAT expiry is
  // decided by the configuration (default: never expires), so tokenExpiresAt
  // stays null unless Meta reports a fixed expiry.
  const configId = process.env.IG_CONFIG_ID ?? "";
  const baseData = {
    accessTokenEncrypted: encryptToken(suat),
    tokenExpiresAt: null,
    businessId: clientBusinessId,
    configId,
    isProfessional: true,
    status: "CONNECTED" as const,
    connectedAt: new Date(),
  };
  for (const account of accounts) {
    const data = { ...baseData, username: account.username };
    await prisma.instagramAccount.upsert({
      where: {
        userId_igUserId: { userId: user.id, igUserId: account.igUserId },
      },
      update: data,
      create: { userId: user.id, igUserId: account.igUserId, ...data },
    });
  }

  return settingsRedirect("ig_connected=1");
}
