import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: `Data Deletion — ${SITE_NAME}`,
  robots: { index: true, follow: true },
};

/**
 * Public Data Deletion Instructions. No authentication required.
 * Wording must match the app's real behaviour:
 *   - Disconnect wipes the encrypted token immediately, marks the account
 *     DISCONNECTED, but keeps the row (username/IDs) so scheduled settings
 *     survive a reconnect.
 *   - Full removal (user record, email, account rows) is done by request.
 */
export default function DataDeletionPage() {
  return (
    <main className="page">
      <div className="shell shell-wide legal-page">
        <header className="page-header">
          <h1>Data Deletion Instructions</h1>
          <p className="subtitle">
            How to remove your Instagram connection and your {SITE_NAME} data.
          </p>
        </header>

        <section className="card legal-card">
          <h2>Option 1 — Disconnect in the app (removes the access token)</h2>
          <p>
            Sign in and open the Connected Accounts page (Settings). Find the
            account, press <b>Disconnect</b>, and confirm. This immediately
            erases the stored access token from our database, so{" "}
            {SITE_NAME} can no longer access the Instagram account. The
            account entry itself is kept in a disconnected state so that any
            scheduling settings survive if you connect the same account again
            later.
          </p>
        </section>

        <section className="card legal-card">
          <h2>Option 2 — Request full deletion by email</h2>
          <p>
            To permanently remove everything — your user record, your email
            address, and all connected-account entries (usernames, account
            IDs, connection metadata) — email us at <b>{CONTACT_EMAIL}</b>{" "}
            from the address you signed up with, using the subject line{" "}
            <b>&ldquo;Delete my data&rdquo;</b>. We will delete your data and
            confirm the deletion by email.
          </p>
        </section>

        <section className="card legal-card">
          <h2>Option 3 — Revoke access through Meta</h2>
          <p>
            You can also remove {SITE_NAME}&rsquo;s access from Instagram&rsquo;s
            side: in Meta&rsquo;s &ldquo;Apps and Websites&rdquo; settings,
            remove {SITE_NAME}. This revokes our token at Meta, and our daily
            connection check will mark the account disconnected and erase the
            stored token. For complete removal of your {SITE_NAME} data, still
            send the email request above.
          </p>
        </section>

        <section className="card legal-card">
          <h2>What we cannot delete</h2>
          <p>
            Data already held by Meta under their own systems is outside our
            control and follows Meta&rsquo;s data policies. Everything stored
            by {SITE_NAME} itself is covered by the options above — and we
            never sell data to anyone, so deletion is final.
          </p>
        </section>

        <p className="legal-footer muted">
          See also our <Link href="/privacy">Privacy Policy</Link> for exactly
          what we store.
        </p>
      </div>
    </main>
  );
}
