/**
 * Minimal fixed-window in-memory rate limiter for brute-force protection on
 * sign-in and sign-up.
 *
 * Serverless note: on Vercel, each function instance keeps its own counter,
 * so the limits are enforced per instance. That is enough to make password
 * guessing impractical for a small team of accounts (each new deploy or
 * scaled instance restarts the window). If this ever becomes a real target,
 * move the counter to Upstash Redis / Neon and keep this interface.
 *
 * No secrets or credentials are recorded here — only a hashed IP + bucket.
 */

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();

// Lazy cap on memory: drop stale buckets when the map grows too large.
function gc(now: number) {
  if (buckets.size < 5_000) return;
  buckets.forEach((v, k) => {
    if (v.resetAt <= now) buckets.delete(k);
  });
}

export interface RateLimitResult {
  ok: boolean;
  /** Seconds until the window resets (only meaningful when !ok). */
  retryAfterSec: number;
}

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  gc(now);
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterSec: 0 };
  }
  existing.count += 1;
  if (existing.count > limit) {
    return { ok: false, retryAfterSec: Math.ceil((existing.resetAt - now) / 1000) };
  }
  return { ok: true, retryAfterSec: 0 };
}

/**
 * Best-effort client IP for rate limiting. On Vercel the platform sets
 * x-real-ip / x-forwarded-for; locally fall back to "local". Only the hash
 * of the IP is used as the limiter key.
 *
 * NextAuth v4 passes authorize()'s request with a plain-headers object in
 * App Router route handlers (no .get method), while route handlers under
 * app/api get a standard Request — both shapes are supported here.
 */
export function clientIpFromRequest(req: unknown): string {
  const h = (req as { headers?: Headers | Record<string, string> })?.headers;
  if (!h) return "local";
  const get = (name: string): string | undefined =>
    typeof (h as Headers).get === "function"
      ? (h as Headers).get(name) ?? undefined
      : (h as Record<string, string>)[name];
  return (
    get("x-real-ip") ??
    get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local"
  );
}
