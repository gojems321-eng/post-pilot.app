"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { IgOnboardingModal } from "./IgOnboardingModal";

interface IgAccountView {
  id: string;
  igUserId: string;
  username: string | null;
  profilePic: string | null;
  isProfessional: boolean;
  status: "CONNECTED" | "DISCONNECTED" | string;
  tokenExpiresAt: string | null;
  connectedAt: string;
  needsReconnect: boolean;
}

function daysLeft(iso: string): number {
  return Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 86400_000));
}

/**
 * Connected Accounts page (this round: connection ONLY — publishing,
 * scheduling and calendar features are hidden). Lists every Instagram
 * account linked to the signed-in user with username, status, token expiry,
 * Reconnect and Disconnect. Multiple accounts are supported: "Connect
 * another account" restarts the OAuth flow with force_reauth=true so
 * Instagram re-prompts for credentials and the user can sign in with a
 * different account; whichever account logs in is stored as its own row.
 *
 * Design-system notes: exactly one `.btn-primary` per view (header button
 * when accounts exist, the empty-state button otherwise); green/amber/red
 * appear only on labeled status badges; loading uses skeletons; error,
 * empty and reconnect states are always rendered as real text.
 */
export function ConnectedAccounts() {
  const [accounts, setAccounts] = useState<IgAccountView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch("/api/ig/accounts", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error ?? "Could not load accounts");
      setAccounts(data.accounts);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Could not load accounts");
      setAccounts(null);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function disconnect(id: string, username: string | null) {
    setBusyId(id);
    setActionError(null);
    try {
      // First attempt: the server answers 409 + requiresConfirmation when
      // legacy scheduled posts exist for this account (data from the
      // publishing round) — warn and ask before pausing them.
      let res = await fetch(`/api/ig/accounts/${id}/disconnect`, { method: "POST" });
      let data = await res.json();
      if (res.status === 409 && data.requiresConfirmation) {
        const proceed = confirm(
          `@${username ?? "this account"} has ${data.scheduledCount} scheduled post(s) from earlier.\n\n` +
            `Disconnecting will PAUSE them. Continue?`
        );
        if (!proceed) return;
        res = await fetch(`/api/ig/accounts/${id}/disconnect`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pauseScheduled: true }),
        });
        data = await res.json();
      }
      if (!res.ok || !data.ok) throw new Error(data.error ?? "Disconnect failed");
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Disconnect failed");
    } finally {
      setBusyId(null);
    }
  }

  const hasAccounts = (accounts?.length ?? 0) > 0;

  return (
    <section aria-label="Connected Instagram accounts" className="shell shell-wide">
      {/* IgOnboardingModal reads the OAuth result from the query string —
          needs a Suspense boundary because of useSearchParams. */}
      <Suspense fallback={null}>
        <IgOnboardingModal />
      </Suspense>

      <header className="page-header spread">
        <div>
          <h2>Connected accounts</h2>
          <p className="subtitle">
            Instagram accounts linked to your workspace. Publishing is not part of this release.
          </p>
        </div>
        {hasAccounts && (
          // force_reauth=true makes Instagram show the login screen again so
          // a different account can be used (each is stored separately).
          <a href="/api/ig/connect?intent=reconnect" className="btn btn-primary">
            ＋ Connect another account
          </a>
        )}
      </header>

      {actionError && (
        <div role="alert" className="banner banner-err">
          <span className="banner-text">{actionError}</span>
          <button onClick={() => setActionError(null)} aria-label="Dismiss message">✕</button>
        </div>
      )}

      {accounts === null && !loadError && (
        <div aria-hidden="true" aria-busy="true">
          {[0, 1].map((i) => (
            <div className="card skeleton-card" key={i} style={{ marginBottom: 12 }}>
              <div className="skeleton skeleton-avatar" />
              <div style={{ display: "grid", gap: 8, flex: 1 }}>
                <div className="skeleton skeleton-line" style={{ width: "40%" }} />
                <div className="skeleton skeleton-line" style={{ width: "60%" }} />
              </div>
            </div>
          ))}
          <p className="muted" style={{ position: "absolute", left: -9999 }}>
            Loading connected accounts…
          </p>
        </div>
      )}

      {loadError && (
        <div className="card empty" role="alert">
          <span className="empty-icon" aria-hidden="true">!</span>
          <h3>Couldn’t load your accounts</h3>
          <p className="muted">{loadError}</p>
          <button className="btn btn-secondary" onClick={load}>Try again</button>
        </div>
      )}

      {accounts?.length === 0 && (
        <div className="card empty">
          <span className="empty-icon" aria-hidden="true">＋</span>
          <h3>No Instagram accounts connected yet</h3>
          <p className="muted">
            Connect a professional (Business or Creator) Instagram account. While the
            app is in Development mode, your account must be listed as a tester in
            the Meta app dashboard.
          </p>
          <a href="/api/ig/connect" className="btn btn-primary">Connect Instagram</a>
        </div>
      )}

      {accounts?.map((a) => {
        const expiringSoon = a.needsReconnect && a.status === "CONNECTED";
        return (
          <div className="card" key={a.id} style={{ marginBottom: 12 }}>
            <div className="account-row">
              <div className="account-id">
                {a.profilePic
                  ? <img className="avatar-img" src={a.profilePic} alt="" width={40} height={40} />
                  : <span className="avatar" aria-hidden="true">@</span>}
                <div className="names">
                  <span className="handle">@{a.username ?? a.igUserId}</span>
                  <span className="meta">
                    {a.status === "CONNECTED"
                      ? a.tokenExpiresAt
                        ? `Token expires in ${daysLeft(a.tokenExpiresAt)} day${daysLeft(a.tokenExpiresAt) === 1 ? "" : "s"}`
                        : "Token does not expire"
                      : "Token revoked or expired"}{" · "}
                    connected {new Date(a.connectedAt).toLocaleDateString()}
                  </span>
                </div>
              </div>
              <div className="actions">
                {a.status === "CONNECTED" && !expiringSoon && (
                  <span className="badge badge-ok"><span className="dot" aria-hidden="true" />Connected</span>
                )}
                {expiringSoon && (
                  <span className="badge badge-warn"><span className="dot" aria-hidden="true" />Expires soon</span>
                )}
                {a.status !== "CONNECTED" && (
                  <span className="badge badge-err"><span className="dot" aria-hidden="true" />Disconnected</span>
                )}
                {a.needsReconnect && (
                  <a href="/api/ig/connect?intent=reconnect" className="btn btn-secondary btn-sm">
                    Reconnect
                  </a>
                )}
                <button
                  className="btn btn-ghost-danger btn-sm"
                  disabled={busyId === a.id}
                  onClick={() => disconnect(a.id, a.username)}
                >
                  {busyId === a.id ? "Disconnecting…" : "Disconnect"}
                </button>
              </div>
            </div>
            {a.needsReconnect && (
              <div
                className={`banner account-note ${a.status === "DISCONNECTED" ? "banner-err" : "banner-warn"}`}
                role="status"
              >
                <span className="banner-text">
                  {a.status === "DISCONNECTED"
                    ? "This account was disconnected — its token expired or was revoked. Reconnect to restore access."
                    : "The token expires within 7 days. Reconnect to renew it."}
                </span>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

export default ConnectedAccounts;
