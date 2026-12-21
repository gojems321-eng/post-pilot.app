import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: `Privacy Policy — ${SITE_NAME}`,
  robots: { index: true, follow: true },
};

/**
 * Public Privacy Policy. No authentication required.
 * The data list must stay in sync with what the app actually stores:
 *   User: email + bcrypt password hash.
 *   InstagramAccount: account ID, username, business/config IDs, status,
 *   timestamps, and the access token in AES-256-GCM encrypted form.
 */
export default function PrivacyPage() {
  return (
    <main className="page">
      <div className="shell shell-wide legal-page">
        <header className="page-header">
          <h1>Privacy Policy</h1>
          <p className="subtitle">
            What {SITE_NAME} stores, why, and what we will never do with it.
          </p>
        </header>

        <section className="card legal-card">
          <h2>What we store</h2>
          <p>
            {SITE_NAME} keeps only the data needed to run your workspace. For
            your user account we store your email address and a salted,
            one-way hash of your password — the password itself is never kept.
            For each Instagram account you connect we store the Instagram
            account ID, the account username, the client business ID and
            configuration ID that Meta assigns to the connection, the
            connection status and timestamps, and the access token Meta gives
            us. The access token is stored only in encrypted form
            (AES-256-GCM), is never displayed in the interface, and never
            appears in logs.
          </p>
        </section>

        <section className="card legal-card">
          <h2>What we do not collect</h2>
          <p>
            We run no advertising or analytics trackers, and we do not collect
            anything beyond the list above. This release of {SITE_NAME} does
            not access your media or posts: publishing features are not
            enabled, so no post content, captions, or media files are stored.
          </p>
        </section>

        <section className="card legal-card">
          <h2>How your data is used</h2>
          <p>
            Your data is used solely to operate the service: signing you in,
            keeping your Instagram connection healthy (a daily check that your
            access token is still valid), showing your connected accounts, and
            notifying you by email if a connection is lost. We do not sell,
            rent, or share your data with advertisers, data brokers, or any
            third party for commercial purposes. Data sent to or from Instagram
            travels only through Meta&rsquo;s official Instagram API.
          </p>
        </section>

        <section className="card legal-card">
          <h2>Meta and Instagram</h2>
          <p>
            Connecting an Instagram account authorizes {SITE_NAME} through
            Meta&rsquo;s platform, so your use of Instagram itself remains
            governed by Meta&rsquo;s own terms and privacy policy. You can
            revoke {SITE_NAME}&rsquo;s access at any time — either from the
            Connected Accounts page in the app or from Meta&rsquo;s
            &ldquo;Apps and Websites&rdquo; settings.
          </p>
        </section>

        <section className="card legal-card">
          <h2>Contact</h2>
          <p>
            Questions about this policy, or a request to see or remove your
            data, can be sent to <b>{CONTACT_EMAIL}</b>. Deletion is described
            step by step on the{" "}
            <Link href="/data-deletion">Data Deletion page</Link>.
          </p>
        </section>
      </div>
    </main>
  );
}
