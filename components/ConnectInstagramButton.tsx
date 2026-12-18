"use client";

/**
 * "Connect Instagram" button — starts the real OAuth flow by navigating to
 * GET /api/ig/connect, which 302s into instagram.com/oauth/authorize.
 */
export function ConnectInstagramButton({ className }: { className?: string }) {
  return (
    <a href="/api/ig/connect" className={className ?? "btn btn-primary"}>
      Connect Instagram
    </a>
  );
}

export default ConnectInstagramButton;
