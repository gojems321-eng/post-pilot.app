/**
 * Instagram API with Unified Login client (Meta's recommended setup, built
 * on Facebook Login for Business). Docs:
 * developers.facebook.com/documentation/instagram-platform/
 * instagram-api-with-unified-login (+ /get-started, /authentication)
 *
 * Flow:
 *   1. /api/ig/connect 302s to facebook.com/dialog/oauth with client_id
 *      (META_APP_ID), config_id (IG_CONFIG_ID), redirect_uri, state.
 *   2. Callback exchanges the code at graph.facebook.com/oauth/access_token
 *      with the META app ID + secret → a Business Integration System User
 *      access token (SUAT). Expiry is decided by the configuration (default:
 *      never expires; 60-day expiry is opt-in in the dashboard).
 *   3. GET /me?fields=client_business_id → the client business ID (required
 *      later by the token management API).
 *   4. GET /me/assigned_instagram_accounts?fields=id,username → the Instagram
 *      professional accounts the client shared during login.
 *
 * All network calls go through igRequest() which normalizes Meta's several
 * error shapes into a single InstagramError with a safe message. Raw error
 * bodies are kept only in memory; they are never persisted or logged with
 * token material.
 */

// Base URLs. IG_TEST_BASE_* overrides exist ONLY for the automated test
// harness (requests are pointed at a local mock Meta server); never set
// them in production.
const GRAPH_BASE = process.env.IG_TEST_BASE_GRAPH ?? "https://graph.facebook.com";
const API_VERSION = "v27.0";
const FETCH_TIMEOUT_MS = 30_000;

import { createHmac } from "node:crypto";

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
  igConfigId: string;
}

function credentials(): IgCredentials {
  const igAppId = process.env.META_APP_ID;
  const igAppSecret = process.env.META_APP_SECRET;
  const igConfigId = process.env.IG_CONFIG_ID;
  if (!igAppId || !igAppSecret || !igConfigId) {
    throw new InstagramError(
      "Instagram is not configured: set META_APP_ID, META_APP_SECRET and IG_CONFIG_ID in the environment"
    );
  }
  return { igAppId, igAppSecret, igConfigId };
}

/** App access token (app_id|app_secret) — used only by the token management API. */
function appAccessToken(): string {
  const { igAppId, igAppSecret } = credentials();
  return `${igAppId}|${igAppSecret}`;
}

/** appsecret_proof: HMAC-SHA256 of the access token, keyed with the app secret. */
function appsecretProof(accessToken: string): string {
  const { igAppSecret } = credentials();
  return createHmac("sha256", igAppSecret).update(accessToken).digest("hex");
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

/* ---------------- OAuth: code → Business Integration System User token ---------------- */

export interface UnifiedTokenResult {
  accessToken: string;
}

/**
 * Exchange the dialog code for a Business Integration System User access
 * token (SUAT). Uses the META app ID + secret (never an "Instagram app"
 * credential) — graph.facebook.com/oauth/access_token. redirect_uri is
 * included to match the dialog request, as the Facebook Login exchange
 * requires.
 */
export async function exchangeCodeForToken(
  code: string,
  redirectUri: string
): Promise<UnifiedTokenResult> {
  const { igAppId, igAppSecret } = credentials();
  const data = await igRequest<{ access_token: string; token_type?: string }>(
    `${GRAPH_BASE}/${API_VERSION}/oauth/access_token?${form({
      client_id: igAppId,
      client_secret: igAppSecret,
      redirect_uri: redirectUri,
      code,
    }).toString()}`
  );
  if (!data.access_token) {
    throw new InstagramError("Token exchange returned no access_token", undefined, data);
  }
  return { accessToken: data.access_token };
}

export interface ClientBusiness {
  clientBusinessId: string;
}

/**
 * The client's business portfolio ID, stored with every token — required by
 * the Business Integration System User Access Token Management API.
 * (With a SUAT, GET /me returns the business integration system user.)
 */
export async function getClientBusinessId(accessToken: string): Promise<ClientBusiness> {
  const data = await igRequest<{ client_business_id?: string | number; id?: string | number }>(
    `${GRAPH_BASE}/${API_VERSION}/me?${form({
      fields: "client_business_id",
      access_token: accessToken,
    }).toString()}`
  );
  if (!data.client_business_id) {
    throw new InstagramError("GET /me returned no client_business_id", undefined, data);
  }
  return { clientBusinessId: String(data.client_business_id) };
}

export interface IgAssignedAccount {
  igUserId: string;
  username: string | null;
}

/**
 * The Instagram professional accounts the client shared with the app during
 * login. One SUAT can cover several accounts; each becomes its own row.
 */
export async function getAssignedInstagramAccounts(
  accessToken: string
): Promise<IgAssignedAccount[]> {
  const data = await igRequest<{
    data?: { id?: string | number; username?: string }[];
  }>(
    `${GRAPH_BASE}/${API_VERSION}/me/assigned_instagram_accounts?${form({
      fields: "id,username",
      access_token: accessToken,
    }).toString()}`
  );
  return (data.data ?? [])
    .filter((a) => a.id !== undefined)
    .map((a) => ({ igUserId: String(a.id), username: a.username ?? null }));
}

/**
 * Token management API (Facebook Login for Business): fetch the client's
 * existing tokens for this app. Used by the daily maintenance job both as a
 * validity probe and, when the configuration opted into 60-day expiry, to
 * obtain the renewed token. access_token here is the APP access token with
 * appsecret_proof; a client business ID scopes the call.
 */
export async function fetchClientSystemUserTokens(
  clientBusinessId: string
): Promise<string[]> {
  const appToken = appAccessToken();
  const data = await igRequest<{ access_token?: string; data?: { access_token: string }[] }>(
    `${GRAPH_BASE}/${API_VERSION}/${encodeURIComponent(clientBusinessId)}/system_user_access_tokens?${form({
      fetch_only: "true",
      access_token: appToken,
      appsecret_proof: appsecretProof(appToken),
    }).toString()}`
  );
  if (data.access_token) return [data.access_token];
  if (Array.isArray(data.data)) return data.data.map((t) => t.access_token);
  return [];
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

/**
 * Detects the "not a professional account" failure. With Unified Login only
 * professional accounts can be shared in the dialog, so this is a backstop
 * for edge-case API errors; the normal signal is an empty assigned-accounts
 * list (handled in the callback as ig_error=no_accounts).
 */
export function isNotProfessionalError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message.toLowerCase() : "";
  return (
    msg.includes("professional") ||
    msg.includes("business account") ||
    msg.includes("creator account")
  );
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
