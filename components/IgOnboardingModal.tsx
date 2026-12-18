"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { oauthErrorMessage } from "@/lib/oauth";

/**
 * Renders the OAuth result banner (messages come from lib/oauth.ts, the same
 * map the test suite verifies) and — for the "account is not professional"
 * case — an onboarding modal with the switch steps. Mount once on /settings;
 * it self-clears the query string on dismissal.
 */
export function IgOnboardingModal() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);

  const igError = searchParams.get("ig_error");
  const igConnected = searchParams.get("ig_connected");
  const message = igError ? oauthErrorMessage(igError) : null;

  useEffect(() => {
    setOpen(igError === "not_professional");
  }, [igError]);

  function dismiss() {
    setOpen(false);
    router.replace("/settings");
  }

  return (
    <>
      {igConnected === "1" && (
        <div role="status" className="banner banner-ok">
          <span className="banner-text">Instagram account connected.</span>
          <button onClick={() => router.replace("/settings")} aria-label="Dismiss">✕</button>
        </div>
      )}

      {message && igError !== "not_professional" && (
        <div role="alert" className="banner banner-err">
          <span className="banner-text">{message}</span>
          <button onClick={() => router.replace("/settings")} aria-label="Dismiss">✕</button>
        </div>
      )}

      {open && igError === "not_professional" && (
        <div className="overlay" onClick={dismiss}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ig-obo-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="ig-obo-title">Switch to a Professional account</h2>
            <p className="muted">
              Instagram’s API only works with professional accounts — it takes about a
              minute and is free:
            </p>
            <ol>
              <li>Open the Instagram app → your profile → <b>☰ Menu → Settings and privacy</b></li>
              <li>Scroll to <b>Account type and tools → Switch to professional account</b></li>
              <li>Pick <b>Business</b> or <b>Creator</b> and follow the prompts (a linked Facebook Page is optional)</li>
              <li>Come back here and press <b>Connect Instagram</b> again</li>
            </ol>
            <p className="muted" style={{ fontSize: 13 }}>
              Help:{" "}
              <a href="https://help.instagram.com/502981931235522" target="_blank" rel="noopener noreferrer">
                instagram.com/help — professional accounts
              </a>
            </p>
            <button className="btn btn-primary" onClick={dismiss}>
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default IgOnboardingModal;
