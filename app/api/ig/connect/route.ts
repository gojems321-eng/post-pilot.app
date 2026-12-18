import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { requireUser } from "@/lib/session";

/**
 * GET /api/ig/connect (?intent=reconnect for re-auth of a broken account)
 * Starts the "Instagram API with Instagram Login" OAuth flow: 302s the user
 * to instagram.com/oauth/authorize with a CSRF state cookie.
 */
export async function GET(req: Request) {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
  }

  const igAppId = process.env.IG_APP_ID;
  if (!igAppId) {
    return NextResponse.json(
      { ok: false, error: "IG_APP_ID is not configured on the server" },
      { status: 500 }
    );
  }

  const siteUrl =
    process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXTAUTH_URL ?? "";
  const redirectUri =
    process.env.IG_REDIRECT_URI ?? `${siteUrl}/api/ig/callback`;
  const isLocal =
    redirectUri.startsWith("http://localhost:") ||
    redirectUri.startsWith("http://127.0.0.1:");
  if (!redirectUri || (!redirectUri.startsWith("https://") && !isLocal)) {
    return NextResponse.json(
      { ok: false, error: "IG_REDIRECT_URI must be set to your public https callback URL" },
      { status: 500 }
    );
  }

  const state = randomBytes(16).toString("hex");
  const cookieStore = await cookies();
  cookieStore.set("ig_oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });

  const authorizeUrl = new URL("https://www.instagram.com/oauth/authorize");
  authorizeUrl.searchParams.set("client_id", igAppId);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  // This round is connection-only: request the MINIMAL scope. Publishing
  // features are hidden; instagram_business_content_publish can be added
  // later together with a new App Review submission.
  authorizeUrl.searchParams.set("scope", "instagram_business_basic");
  authorizeUrl.searchParams.set("state", state);
  // Re-connecting a specific account: force Instagram to re-prompt for
  // credentials instead of silently reusing the browser session.
  if (new URL(req.url).searchParams.get("intent") === "reconnect") {
    authorizeUrl.searchParams.set("force_reauth", "true");
  }

  return NextResponse.redirect(authorizeUrl.toString());
}
