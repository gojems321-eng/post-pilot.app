"use client";

/**
 * "Connect Instagram" button — starts the Unified Login flow by navigating
 * to GET /api/ig/connect, which 302s into facebook.com/dialog/oauth
 * (Facebook Login for Business, config_id-based).
 */
export function ConnectInstagramButton({ className }: { className?: string }) {
  return (
    <a href="/api/ig/connect" className={className ?? "btn btn-primary"}>
      Connect Instagram
    </a>
  );
}

export default ConnectInstagramButton;
