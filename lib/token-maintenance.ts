import { prisma } from "./prisma";
import { encryptToken, decryptToken } from "./crypto";
import { refreshLongLivedToken, InstagramError } from "./instagram";
import { sendEmail } from "./email";

/**
 * Daily token maintenance policy (shared by the cron route and tests).
 *
 * Meta's rules: a long-lived token lives ~60 days and ig_refresh_token works
 * ONLY on valid (unexpired) tokens at least 24 hours old. An expired token is
 * dead — refreshing it always fails — so expired accounts are marked
 * DISCONNECTED (needs reconnection) instead of attempting a doomed refresh.
 */
export const REFRESH_WINDOW_DAYS = 30;
export const MIN_TOKEN_AGE_MS = 24 * 3600_000;
/** Long-lived tokens are issued with ~60 days of validity. */
export const TOKEN_VALIDITY_MS = 60 * 86400_000;

export interface MaintenanceSummary {
  checked: number;
  refreshed: number;
  disconnected: number;
  skippedTooYoung: number;
}

export async function runTokenMaintenance(): Promise<MaintenanceSummary> {
  const now = new Date();
  const horizon = new Date(now.getTime() + REFRESH_WINDOW_DAYS * 86400_000);
  const accounts = await prisma.instagramAccount.findMany({
    where: { status: "CONNECTED", tokenExpiresAt: { lte: horizon } },
    include: { user: true },
  });

  const summary: MaintenanceSummary = { checked: accounts.length, refreshed: 0, disconnected: 0, skippedTooYoung: 0 };

  for (const account of accounts) {
    // Approximate the issue time from expiry when tokenIssuedAt is missing
    // (rows created before this field existed).
    const issuedAt =
      account.tokenIssuedAt ??
      new Date(account.tokenExpiresAt.getTime() - TOKEN_VALIDITY_MS);
    const age = now.getTime() - issuedAt.getTime();

    if (account.tokenExpiresAt.getTime() <= now.getTime()) {
      await prisma.instagramAccount.update({
        where: { id: account.id },
        data: { status: "DISCONNECTED" },
      });
      summary.disconnected += 1;
      await notifyReconnect(
        account.user?.email,
        account.username,
        "its access token has expired (expired tokens cannot be refreshed)"
      );
      continue;
    }

    if (age < MIN_TOKEN_AGE_MS) {
      summary.skippedTooYoung += 1; // not refreshable yet; plenty of runway left
      continue;
    }

    try {
      const current = decryptToken(account.accessTokenEncrypted);
      const { accessToken, expiresIn } = await refreshLongLivedToken(current);
      await prisma.instagramAccount.update({
        where: { id: account.id },
        data: {
          accessTokenEncrypted: encryptToken(accessToken),
          tokenIssuedAt: new Date(),
          tokenExpiresAt: new Date(Date.now() + expiresIn * 1000),
          status: "CONNECTED",
        },
      });
      summary.refreshed += 1;
    } catch (e) {
      const message =
        e instanceof InstagramError ? e.message : e instanceof Error ? e.message : String(e);
      console.error(`[ig:tokens] refresh failed for account ${account.id}: ${message}`);
      await prisma.instagramAccount.update({
        where: { id: account.id },
        data: { status: "DISCONNECTED" },
      });
      summary.disconnected += 1;
      await notifyReconnect(account.user?.email, account.username, `its token could not be renewed (${message})`);
    }
  }

  return summary;
}

async function notifyReconnect(
  email: string | null | undefined,
  username: string | null,
  cause: string
): Promise<void> {
  if (!email) return;
  await sendEmail({
    to: email,
    subject: "PostPilot: Instagram needs to be reconnected",
    body:
      `Hi,\n\n` +
      `The Instagram account @${username ?? ""} needs to be reconnected: ${cause}. ` +
      `Any posts scheduled for it are paused or will fail until you reconnect.\n\n` +
      `Reconnect on the Connected Accounts page: ${process.env.NEXT_PUBLIC_SITE_URL ?? ""}/settings\n\n` +
      `— PostPilot`,
  }).catch(() => undefined);
}
