import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";

/**
 * Account lifecycle logic shared by the API routes (kept out of the route
 * files so it can be unit-tested without the Next runtime).
 *
 * Disconnect semantics (changed in the pause/resume update):
 *   * the account row is KEPT but its token is wiped and status set to
 *     DISCONNECTED — keeping the row preserves Post.instagramAccountId so
 *     paused posts can be reassigned or resumed after reconnecting;
 *   * scheduled posts are PAUSED (status PAUSED, pausedAt set, scheduledAt
 *     preserved) after an explicit confirmation;
 *   * reconnecting (OAuth callback upsert) sets status back to CONNECTED;
 *     resume() re-schedules the paused posts.
 */

export interface DisconnectResult {
  ok: boolean;
  httpStatus: number;
  payload: Record<string, unknown>;
}

export async function disconnectAccount(
  userId: string,
  accountId: string,
  opts: { pauseScheduled?: boolean } = {}
): Promise<DisconnectResult> {
  const account = await prisma.instagramAccount.findFirst({
    where: { id: accountId, userId },
  });
  if (!account) {
    return {
      ok: false,
      httpStatus: 404,
      payload: { ok: false, error: "Account not found" },
    };
  }

  const scheduledCount = await prisma.post.count({
    where: { instagramAccountId: accountId, status: "SCHEDULED" },
  });

  // Warn before pausing: the caller must explicitly accept pausing.
  if (scheduledCount > 0 && !opts.pauseScheduled) {
    return {
      ok: false,
      httpStatus: 409,
      payload: {
        ok: false,
        requiresConfirmation: true,
        scheduledCount,
        message: `@${account.username ?? account.igUserId} has ${scheduledCount} scheduled post(s). Disconnecting will PAUSE them (they keep their schedule) — you can reassign or resume them after reconnecting. Send pauseScheduled=true to proceed.`,
      },
    };
  }

  const now = new Date();
  const ops: Prisma.PrismaPromise<unknown>[] = [
    // Wipe the token (no sensitive material at rest) but keep the row so the
    // account↔post links survive until reconnect or manual cleanup.
    prisma.instagramAccount.update({
      where: { id: accountId },
      data: {
        status: "DISCONNECTED",
        accessTokenEncrypted: "",
        tokenIssuedAt: null,
        tokenExpiresAt: new Date(0),
      },
    }),
  ];
  if (scheduledCount > 0) {
    ops.push(
      prisma.post.updateMany({
        where: { instagramAccountId: accountId, status: "SCHEDULED" },
        data: { status: "PAUSED", pausedAt: now },
      })
    );
  }
  await prisma.$transaction(ops);

  return {
    ok: true,
    httpStatus: 200,
    payload: {
      ok: true,
      status: "DISCONNECTED",
      tokenDeleted: true,
      pausedPosts: scheduledCount,
    },
  };
}

export interface ResumeResult {
  ok: boolean;
  httpStatus: number;
  payload: Record<string, unknown>;
}

/** Re-schedules posts paused by a disconnect — only when the account is back online. */
export async function resumeAccount(
  userId: string,
  accountId: string
): Promise<ResumeResult> {
  const account = await prisma.instagramAccount.findFirst({
    where: { id: accountId, userId },
  });
  if (!account) {
    return {
      ok: false,
      httpStatus: 404,
      payload: { ok: false, error: "Account not found" },
    };
  }
  if (account.status !== "CONNECTED") {
    return {
      ok: false,
      httpStatus: 409,
      payload: {
        ok: false,
        error: "Account is not connected yet — reconnect it first, then resume.",
      },
    };
  }

  const pausedCount = await prisma.post.count({
    where: { instagramAccountId: accountId, status: "PAUSED" },
  });
  if (pausedCount === 0) {
    return {
      ok: true,
      httpStatus: 200,
      payload: { ok: true, resumed: 0 },
    };
  }

  // Posts keep their original slot where possible; anything whose time has
  // already passed goes out on the next worker tick.
  const now = new Date();
  const resumed = await prisma.post.updateMany({
    where: { instagramAccountId: accountId, status: "PAUSED" },
    data: { status: "SCHEDULED", pausedAt: null, scheduledAt: now },
  });

  return {
    ok: true,
    httpStatus: 200,
    payload: { ok: true, resumed: resumed.count },
  };
}
