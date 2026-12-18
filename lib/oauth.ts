/**
 * Shared OAuth plumbing for the Business Login for Instagram flow:
 *  - the canonical ig_error → human message map (used by the settings UI,
 *    so what users read is exactly what the tests verify);
 *  - timing-safe CSRF state verification.
 */

export const OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied:
    "You denied the Instagram permission request. Instagram cannot show your account information without it — press “Connect Instagram” again if you change your mind.",
  redirect_uri:
    "Redirect URI mismatch: the callback URL configured on the server does not exactly match a URI registered in the Meta app dashboard (Settings → Basic → Authorization redirect URIs). Compare them character by character — https, trailing slashes and the path must be identical.",
  not_professional:
    "Your Instagram account must be a Professional (Business or Creator) account to connect. Switch account type in the Instagram app (Settings → Account type) and try again.",
  state_mismatch:
    "The connection attempt expired or was tampered with (CSRF state check failed). Press “Connect Instagram” again — no data was stored.",
  invalid_callback:
    "Instagram returned an unexpected response (missing or malformed code). Please try again.",
  exchange_failed:
    "Instagram rejected the authorization code (it may have expired — codes are single-use and last minutes only). Please try again; if it persists, check IG_APP_ID / IG_APP_SECRET.",
  profile_failed:
    "Connected, but the Instagram profile could not be read. Please reconnect.",
  authorization_failed:
    "Instagram authorization failed. Please try again.",
  not_signed_in: "Please sign in before connecting Instagram.",
};

export function oauthErrorMessage(code: string): string {
  return OAUTH_ERROR_MESSAGES[code] ?? "Something went wrong connecting Instagram. Please try again.";
}

/**
 * CSRF state check: the state query param from the callback must match the
 * httpOnly cookie set by /api/ig/connect. Compared with a constant-time
 * equality check so a forged state can't be probed byte by byte.
 */
export function verifyState(cookieState: string | undefined, paramState: string): boolean {
  if (!cookieState || !paramState) return false;
  if (cookieState.length !== paramState.length) return false;
  let diff = 0;
  for (let i = 0; i < cookieState.length; i++) {
    diff |= cookieState.charCodeAt(i) ^ paramState.charCodeAt(i);
  }
  return diff === 0;
}
