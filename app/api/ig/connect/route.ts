import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { requireUser } from "@/lib/session";

/**
 * GET /api/ig/connect (?intent=reconnect for re-auth of a broken account)
 * Starts the "Instagram API with Unified Login" flow (Facebook Login for
 * Business): 302s the user to facebook.com/dialog/oauth with the META app
 * ID, the configuration ID (config_id) and a CSRF state cookie. The client
 * can log in with Instagram or Facebook credentials.
 */
export async function GET(req: Request) {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
  }

  const metaAppId = process.env.META_APP_ID;
  const igConfigId = process.env.IG_CONFIG_ID;
  const missing = [
    !metaAppId ? "META_APP_ID" : null,
    !igConfigId ? "IG_CONFIG_ID" : null,
  ].filter(Boolean);
  if (missing.length > 0) {
    return NextResponse.json(
      { ok: false, error: `Not configured on the server: ${missing.join(", ")}` },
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

  // Facebook Login for Business dialog (Unified Login). Permissions and
  // assets come from the configuration identified by config_id — the URL
  // carries no scope parameter. `prompt=login` keeps both login options
  // visible instead of silently reusing the browser session.
  const authorizeUrl = new URL("https://www.facebook.com/dialog/oauth");
  authorizeUrl.searchParams.set("client_id", metaAppId as string);
  authorizeUrl.searchParams.set("config_id", igConfigId as string);
  authorizeUrl.searchParams.set("redirect_uri", redirectUri);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("prompt", "login");
  // Re-connecting a specific account: re-request previously declined
  // permissions instead of a silent no-op.
  if (new URL(req.url).searchParams.get("intent") === "reconnect") {
    authorizeUrl.searchParams.set("auth_type", "rerequest");
  }

  return NextResponse.redirect(authorizeUrl.toString());
}
