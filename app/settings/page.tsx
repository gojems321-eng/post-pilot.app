import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { SignOutButton } from "@/components/SignOutButton";
import { ConnectedAccounts } from "@/components/ConnectedAccounts";
import { authOptions } from "@/lib/auth";
import { oauthErrorMessage } from "@/lib/oauth";

/**
 * Settings — the only product surface in this release. Publishing,
 * scheduling and calendar features are hidden until the publishing round
 * is re-enabled. Server-side auth guard: no session → /login.
 *
 * OAuth results arrive as query flags from /api/ig/callback
 * (?ig_connected=1 or ?ig_error=<code>) and render as banners.
 */
export default async function SettingsPage({
  searchParams,
}: {
  searchParams: { ig_connected?: string; ig_error?: string };
}) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/login");

  const name = session.user?.name ?? session.user?.email ?? "there";
  const igConnected = searchParams.ig_connected === "1";
  const igError = searchParams.ig_error;

  return (
    <main className="page">
      <header style={{ width: "100%", maxWidth: 860, marginBottom: 8 }}>
        <div className="spread">
          <span className="brand">
            <span className="brand-mark" aria-hidden="true">PP</span>PostPilot
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span className="muted" style={{ fontSize: 14 }}>{name}</span>
            <SignOutButton />
          </div>
        </div>
      </header>

      <div className="shell shell-wide">
        <header className="page-header">
          <h1>Settings</h1>
          <p className="subtitle">
            Welcome, {name}. Manage your workspace and connected accounts below.
          </p>
        </header>
        {igConnected && (
          <p role="status" className="banner banner-ok">
            <span className="banner-text">
              Instagram account connected. You can disconnect it here at any time.
            </span>
          </p>
        )}
        {igError && (
          <p role="alert" className="banner banner-err">
            <span className="banner-text">{oauthErrorMessage(igError)}</span>
          </p>
        )}
        <ConnectedAccounts />
      </div>
    </main>
  );
}
