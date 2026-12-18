/**
 * Instagram API with Instagram Login client (NOT Basic Display API, NOT
 * Facebook Login). Docs: developers.facebook.com/documentation/instagram-platform/
 * instagram-api-with-instagram-login
 *
 * All network calls go through igRequest() which normalizes Meta's several
 * error shapes into a single InstagramError with a safe message. Raw error
 * bodies are kept only in memory; they are never persisted or logged with
 * token material.
 */

// Base URLs. IG_TEST_BASE_* overrides exist ONLY for the automated test
// harness (requests are pointed at a local mock Meta server); never set
// them in production.
const GRAPH_BASE = process.env.IG_TEST_BASE_GRAPH ?? "https://graph.instagram.com";
const IG_API_BASE = process.env.IG_TEST_BASE_OAUTH ?? "https://api.instagram.com";
const API_VERSION = "v23.0";
const FETCH_TIMEOUT_MS = 30_000;

export const POLL_INTERVAL_MS = Number(process.env.IG_TEST_POLL_INTERVAL_MS ?? 2_000);
export const POLL_MAX_ATTEMPTS = Number(process.env.IG_TEST_POLL_MAX_ATTEMPTS ?? 60); // ~2 min per container

export class InstagramError extends Error {
  constructor(
    message: string,
    public readonly apiCode?: number,
    public readonly raw?: unknown
  ) {
    super(message);
    this.name = "InstagramError";
  }
}

export interface IgCredentials {
  igAppId: string;
  igAppSecret: string;
}

function credentials(): IgCredentials {
  const igAppId = process.env.IG_APP_ID;
  const igAppSecret = process.env.IG_APP_SECRET;
  if (!igAppId || !igAppSecret) {
    throw new InstagramError(
      "Instagram app is not configured: set IG_APP_ID and IG_APP_SECRET in the environment"
    );
  }
  return { igAppId, igAppSecret };
}

interface IgErrorBody {
  error?: { message?: string; error_message?: string; code?: number; type?: string };
  error_message?: string;
  message?: string;
  code?: number;
}

async function igRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const text = await res.text();
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text.slice(0, 500) };
    }
    if (!res.ok) {
      const err = (body as IgErrorBody)?.error ?? (body as IgErrorBody);
      const msg =
        err?.error_message ??
        err?.message ??
        `Instagram API error (HTTP ${res.status})`;
      throw new InstagramError(String(msg), err?.code, body);
    }
    return body as T;
  } catch (e) {
    if (e instanceof InstagramError) throw e;
    if ((e as Error).name === "AbortError") {
      throw new InstagramError("Instagram API request timed out");
    }
    throw new InstagramError(
      `Could not reach the Instagram API: ${(e as Error).message}`
    );
  } finally {
    clearTimeout(timer);
  }
}

function form(fields: Record<string, string>): URLSearchParams {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) p.set(k, v);
  return p;
}

/* ---------------- OAuth token exchange ---------------- */

export interface ShortLivedTokenResult {
  accessToken: string;
  igUserId: string;
  permissions: string[];
}

export async function exchangeCodeForShortLivedToken(
  code: string,
  redirectUri: string
): Promise<ShortLivedTokenResult> {
  const { igAppId, igAppSecret } = credentials();
  const data = await igRequest<{
    access_token: string;
    user_id: string | number;
    permissions?: string[];
  }>(`${IG_API_BASE}/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form({
      client_id: igAppId,
      client_secret: igAppSecret,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code,
    }).toString(),
  });
  if (!data.access_token) {
    throw new InstagramError("Token exchange returned no access_token", undefined, data);
  }
  return {
    accessToken: data.access_token,
    igUserId: String(data.user_id),
    permissions: data.permissions ?? [],
  };
}

export interface LongLivedTokenResult {
  accessToken: string;
  /** Seconds until expiry — long-lived tokens last ~60 days. */
  expiresIn: number;
}

export async function exchangeForLongLivedToken(
  shortLivedToken: string
): Promise<LongLivedTokenResult> {
  const { igAppSecret } = credentials();
  const data = await igRequest<{ access_token: string; expires_in: number | string }>(
    `${GRAPH_BASE}/access_token?${form({
      grant_type: "ig_exchange_token",
      client_secret: igAppSecret,
      access_token: shortLivedToken,
    }).toString()}`
  );
  if (!data.access_token) {
    throw new InstagramError("Long-lived token exchange returned no access_token", undefined, data);
  }
  return { accessToken: data.access_token, expiresIn: Number(data.expires_in ?? 60 * 86400) };
}

export async function refreshLongLivedToken(
  longLivedToken: string
): Promise<LongLivedTokenResult> {
  const data = await igRequest<{ access_token: string; expires_in: number | string }>(
    `${GRAPH_BASE}/refresh_access_token?${form({
      grant_type: "ig_refresh_token",
      access_token: longLivedToken,
    }).toString()}`
  );
  if (!data.access_token) {
    throw new InstagramError("Token refresh returned no access_token", undefined, data);
  }
  return { accessToken: data.access_token, expiresIn: Number(data.expires_in ?? 60 * 86400) };
}

export interface IgAccountInfo {
  igUserId: string;
  username: string;
  /** BUSINESS | CREATOR | MEDIA_CREATOR | ENTERPRISE | … */
  accountType?: string;
}

export async function getAccountInfo(accessToken: string): Promise<IgAccountInfo> {
  const data = await igRequest<{
    user_id?: string | number;
    id?: string | number;
    username: string;
    account_type?: string;
  }>(
    `${GRAPH_BASE}/${API_VERSION}/me?${form({
      fields: "user_id,username,account_type",
      access_token: accessToken,
    }).toString()}`
  );
  if (!data.username) {
    throw new InstagramError("GET /me returned no username", undefined, data);
  }
  return {
    igUserId: String(data.user_id ?? data.id),
    username: data.username,
    accountType: data.account_type,
  };
}

/**
 * Positive check on the profile's account_type (BUSINESS / CREATOR /
 * MEDIA_CREATOR / ENTERPRISE are professional). Personal accounts slip past
 * the token exchange error sniffing in some flows, so the profile check is
 * the authoritative gate before anything is stored.
 */
export function isProfessionalAccount(accountType?: string): boolean {
  if (!accountType) return false;
  return ["BUSINESS", "CREATOR", "MEDIA_CREATOR", "ENTERPRISE"].includes(
    accountType.toUpperCase()
  );
}

/**
 * The authoritative per-account publishing limit, read from Meta's
 * content_publishing_limit endpoint — NOT hard-coded. quota_total defaults
 * to 50/24h (Meta may adjust it), quota_usage counts posts in the window.
 * Callers fall back to a local count only if this endpoint fails.
 */
export interface PublishingLimit {
  quotaTotal: number;
  quotaUsage: number;
}

export async function getPublishingLimit(
  igUserId: string,
  accessToken: string
): Promise<PublishingLimit> {
  const data = await igRequest<{ quota_total?: number | string; quota_usage?: number | string }>(
    `${GRAPH_BASE}/${API_VERSION}/${encodeURIComponent(igUserId)}/content_publishing_limit?${form({
      fields: "quota_total,quota_usage",
      access_token: accessToken,
    }).toString()}`
  );
  return {
    quotaTotal: Number(data.quota_total ?? 50),
    quotaUsage: Number(data.quota_usage ?? 0),
  };
}

/* ---------------- Media containers & publishing ---------------- */

export interface ContainerParams {
  // Required for single image/video containers; omitted for CAROUSEL
  // parents (their children carry the media).
  image_url?: string;
  caption?: string;
  is_carousel_item?: boolean;
  media_type?: "CAROUSEL";
  children?: string[];
}

export async function createMediaContainer(
  igUserId: string,
  accessToken: string,
  params: ContainerParams
): Promise<string> {
  const fields: Record<string, string> = {
    access_token: accessToken,
  };
  if (params.image_url) fields.image_url = params.image_url;
  if (params.caption) fields.caption = params.caption;
  if (params.is_carousel_item) fields.is_carousel_item = "true";
  if (params.children) fields.children = params.children.join(",");
  if (params.media_type) fields.media_type = params.media_type;

  const data = await igRequest<{ id: string }>(
    `${GRAPH_BASE}/${API_VERSION}/${encodeURIComponent(igUserId)}/media`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form(fields).toString(),
    }
  );
  if (!data.id) {
    throw new InstagramError("Container creation returned no id", undefined, data);
  }
  return data.id;
}

export interface ContainerStatus {
  statusCode: "IN_PROGRESS" | "FINISHED" | "ERROR" | string;
  errorMessage?: string;
}

export async function getContainerStatus(
  containerId: string,
  accessToken: string
): Promise<ContainerStatus> {
  const data = await igRequest<{
    status_code: string;
    status?: string | { code?: number; message?: string };
  }>(
    `${GRAPH_BASE}/${API_VERSION}/${encodeURIComponent(containerId)}?${form({
      fields: "status_code,status",
      access_token: accessToken,
    }).toString()}`
  );
  let errorMessage: string | undefined;
  if (typeof data.status === "string") errorMessage = data.status;
  else if (data.status?.message) errorMessage = data.status.message;
  return { statusCode: data.status_code, errorMessage };
}

export async function waitForContainer(
  containerId: string,
  accessToken: string
): Promise<void> {
  for (let attempt = 0; attempt < POLL_MAX_ATTEMPTS; attempt++) {
    const { statusCode, errorMessage } = await getContainerStatus(containerId, accessToken);
    if (statusCode === "FINISHED") return;
    if (statusCode === "ERROR") {
      throw new InstagramError(
        errorMessage || "Media container processing failed on Instagram's side"
      );
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new InstagramError(
    `Container ${containerId} did not finish processing within ${Math.round(
      (POLL_MAX_ATTEMPTS * POLL_INTERVAL_MS) / 1000
    )}s`
  );
}

export interface PublishResult {
  igMediaId: string;
  permalink: string | null;
}

export async function publishContainer(
  igUserId: string,
  accessToken: string,
  creationId: string
): Promise<PublishResult> {
  const data = await igRequest<{ id: string }>(
    `${GRAPH_BASE}/${API_VERSION}/${encodeURIComponent(igUserId)}/media_publish`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form({ access_token: accessToken, creation_id: creationId }).toString(),
    }
  );
  if (!data.id) {
    throw new InstagramError("media_publish returned no media id", undefined, data);
  }
  // Permalink can lag a few seconds behind publication — tolerate absence.
  let permalink: string | null = null;
  try {
    const info = await igRequest<{ permalink?: string }>(
      `${GRAPH_BASE}/${API_VERSION}/${encodeURIComponent(data.id)}?${form({
        fields: "permalink",
        access_token: accessToken,
      }).toString()}`
    );
    permalink = info.permalink ?? null;
  } catch {
    permalink = null;
  }
  return { igMediaId: data.id, permalink };
}

export interface PublishPostInput {
  caption: string;
  /** Public https URLs, 1–10 items. More than 1 publishes as a carousel. */
  imageUrls: string[];
}

export interface PublishPostOptions {
  /**
   * Idempotent retries: before creating new containers, reuse the parent
   * container from the failed attempt. Its status is checked first — a
   * FINISHED container goes straight to media_publish, so a crash after a
   * successful publish can never create a duplicate post.
   */
  reuseContainerId?: string | null;
  /** Called as soon as the parent (single-image or carousel) container exists. */
  onContainerCreated?: (containerId: string) => Promise<void> | void;
}

export interface PublishPostResult {
  igMediaId: string;
  permalink: string | null;
  /** True when Meta reports the container was already published (dedup). */
  alreadyPublished?: boolean;
}

export const MAX_CAROUSEL_ITEMS = 10;
export const MAX_CAPTION_LENGTH = 2200;

export function isAlreadyPublishedError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message.toLowerCase() : "";
  return (
    (msg.includes("already") && (msg.includes("publish") || msg.includes("posted"))) ||
    msg.includes("duplicate")
  );
}

/**
 * Full publish pipeline for one post: container(s) → wait for FINISHED →
 * media_publish. Single image posts skip the carousel machinery entirely.
 */
export async function publishPost(
  accessToken: string,
  igUserId: string,
  input: PublishPostInput,
  options: PublishPostOptions = {}
): Promise<PublishPostResult> {
  const urls = input.imageUrls;
  if (urls.length === 0) throw new InstagramError("A post needs at least one image");
  if (urls.length > MAX_CAROUSEL_ITEMS) {
    throw new InstagramError(`Carousels support at most ${MAX_CAROUSEL_ITEMS} items`);
  }
  if (input.caption.length > MAX_CAPTION_LENGTH) {
    throw new InstagramError(`Caption exceeds ${MAX_CAPTION_LENGTH} characters`);
  }
  for (const url of urls) {
    if (!/^https:\/\//.test(url)) {
      throw new InstagramError("Image URLs must be public https URLs (Instagram fetches them server-side)");
    }
  }

  // Idempotent retry: check the previous attempt's container before touching
  // the API for anything new.
  const reuse = options.reuseContainerId;
  if (reuse) {
    const { statusCode } = await getContainerStatus(reuse, accessToken);
    if (statusCode === "FINISHED") {
      try {
        return await publishContainer(igUserId, accessToken, reuse);
      } catch (e) {
        if (isAlreadyPublishedError(e)) {
          return { igMediaId: reuse, permalink: null, alreadyPublished: true };
        }
        throw e;
      }
    }
    if (statusCode === "IN_PROGRESS") {
      await waitForContainer(reuse, accessToken);
      try {
        return await publishContainer(igUserId, accessToken, reuse);
      } catch (e) {
        if (isAlreadyPublishedError(e)) {
          return { igMediaId: reuse, permalink: null, alreadyPublished: true };
        }
        throw e;
      }
    }
    // ERROR (or unknown): fall through and build fresh containers.
  }

  if (urls.length === 1) {
    const containerId = await createMediaContainer(igUserId, accessToken, {
      image_url: urls[0],
      caption: input.caption,
    });
    await options.onContainerCreated?.(containerId);
    await waitForContainer(containerId, accessToken);
    return publishContainer(igUserId, accessToken, containerId);
  }

  const childIds: string[] = [];
  for (const url of urls) {
    childIds.push(
      await createMediaContainer(igUserId, accessToken, {
        image_url: url,
        is_carousel_item: true,
      })
    );
  }
  for (const childId of childIds) {
    await waitForContainer(childId, accessToken);
  }
  const parentId = await createMediaContainer(igUserId, accessToken, {
    media_type: "CAROUSEL",
    children: childIds,
    caption: input.caption,
  });
  await options.onContainerCreated?.(parentId);
  await waitForContainer(parentId, accessToken);
  return publishContainer(igUserId, accessToken, parentId);
}

/** Detects the "account is not professional" failure so the UI can onboard. */
export function isNotProfessionalError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message.toLowerCase() : "";
  return (
    msg.includes("professional") ||
    msg.includes("business account") ||
    msg.includes("creator account") ||
    msg.includes("instagram api with instagram login")
  );
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
