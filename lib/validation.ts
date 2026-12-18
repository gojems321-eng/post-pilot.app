import { z } from "zod";

/** OAuth callback query params coming back from instagram.com. */
export const oauthCallbackSchema = z.object({
  code: z.string().min(5).max(512),
  state: z.string().min(8).max(128),
});

/** Short OAuth error return (?error=access_denied&error_description=...). */
export const oauthErrorSchema = z.object({
  error: z.string().min(1).max(128),
  error_description: z.string().max(512).optional(),
});

export const retryParamsSchema = z.object({
  id: z.string().min(5).max(64).regex(/^[a-zA-Z0-9_-]+$/, "Invalid post id"),
});

/** InstagramAccount row id (route param for per-account operations). */
export const accountIdSchema = z.object({
  id: z.string().min(5).max(64).regex(/^[a-zA-Z0-9_-]+$/, "Invalid account id"),
});

/** Disconnect body: explicit opt-in to pausing scheduled posts. */
export const pauseBodySchema = z.object({
  pauseScheduled: z.boolean().optional(),
});

/** Composer payload — instagramAccountId is mandatory. */
export const createPostSchema = z.object({
  caption: z
    .string()
    .min(1, "Caption is required")
    .max(2200, "Caption exceeds Instagram's 2,200-character limit"),
  mediaIds: z
    .array(z.string().min(5).max(64))
    .min(1, "A post needs at least one image")
    .max(10, "Carousels support at most 10 items"),
  instagramAccountId: z
    .string()
    .min(5, "instagramAccountId is required — pick a target account in the composer"),
  scheduledAt: z.coerce.date().optional(),
  publishNow: z.boolean().optional(),
});

export function zodMessage(e: z.ZodError): string {
  return e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
}
