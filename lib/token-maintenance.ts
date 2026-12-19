import { prisma } from "./prisma";
import { encryptToken } from "./crypto";
import { InstagramError, fetchClientSystemUserTokens } from "./instagram";
import { sendEmail } from "./email";

/**
 * Daily token maintenance policy for the Instagram API with Unified Login.
 *
 * The token stored per account is a Business Integration System User access
 * token (SUAT). Unlike the old 60-day Instagram user tokens:
 *  - expiry is decided by the Unified Login configuration in the dashboard;
 *    the default is NEVER EXPIRES, with 60-day expiry as an opt-in
 *    (`set_token_expires_in_60_days`), so tokenExpiresAt is usually null;
 *  - there is no refresh-by-grant endpoint. Renewal happens through the
 *    Business Integration System User Access Token Management API
 *    (GET /<client_business_id>/system_user_access_tokens?fetch_only=true),
 *    which returns the current token(s) for that client business;
 *  - a token dies immediately if the client removes the app from their
 *    business portfolio or moves the Instagram account — the correct
 *    response is to mark DISCONNECTED and ask for a reconnect, not retry.
 *
 * So the daily job:
 *   1. probes every CONNECTED account by fetching the client's current
 *      tokens from the management API (also serving as the renewal path
 *      when the configuration chose 60-day expiry);
 *   2. if a fresh token comes back, re-encrypts and stores it;
 *   3. if the stored token is no longer among the client's tokens (revoked
 *      or expired), marks the account DISCONNECTED and emails the user.
 */
export interface MaintenanceSummary {
  checked: number;
  refreshed: number;
  disconnected: number;
  probeFailed: number;
}

export async function runTokenMaintenance(): Promise<MaintenanceSummary> {
  const accounts = await prisma.instagramAccount.findMany({
    where: { status: "CONNECTED" },
    include: { user: true },
  });

  const summary: MaintenanceSummary = {
    checked: accounts.length,
    refreshed: 0,
    disconnected: 0,
    probeFailed: 0,
  };

  // Group accounts by client business — one management-API call per client.
  const byClient = new Map<string, typeof accounts>();
  for (const account of accounts) {
    const list = byClient.get(account.businessId) ?? [];
    list.push(account);
    byClient.set(account.businessId, list);
  }

  // Array.from instead of iterating the Map directly (TS target < es2015).
  for (const [clientBusinessId, clientAccounts] of Array.from(byClient.entries())) {
    let freshTokens: string[] | null = null;
    try {
      freshTokens = await fetchClientSystemUserTokens(clientBusinessId);
    } catch (e) {
      const message =
        e instanceof InstagramError ? e.message : e instanceof Error ? e.message : String(e);
      console.error(
        `[ig:tokens] management API failed for client business ${clientBusinessId}: ${message}`
      );
      summary.probeFailed += clientAccounts.length;
      // Transient API/network failure: keep accounts CONNECTED, retry tomorrow.
      continue;
    }

    for (const account of clientAccounts) {
      if (freshTokens && freshTokens.length > 0) {
        // The management API returns the CURRENT token(s). When it differs
        // from the stored one (60-day-expiry configs rotate), store the new
        // one; for never-expiring configs it is identical, which confirms
        // validity.
        const current = freshTokens[0];
        const { decryptToken } = await import("./crypto");
        let changed = false;
        try {
          changed = decryptToken(account.accessTokenEncrypted) !== current;
        } catch {
          changed = true; // unreadable stored token → overwrite with fresh one
        }
        if (changed) {
          await prisma.instagramAccount.update({
            where: { id: account.id },
            data: {
              accessTokenEncrypted: encryptToken(current),
              tokenIssuedAt: new Date(),
              status: "CONNECTED",
            },
          });
          summary.refreshed += 1;
        }
        continue;
      }

      // No tokens returned for this client business → revoked/expired.
      await prisma.instagramAccount.update({
        where: { id: account.id },
        data: { status: "DISCONNECTED" },
      });
      summary.disconnected += 1;
      await notifyReconnect(
        account.user?.email,
        account.username,
        "its access token is no longer valid (the app was removed from the business portfolio, the account was moved, or the configured expiry passed)"
      );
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
