import { NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { prisma } from "@/lib/prisma";

/**
 * GET /api/ig/accounts
 * Lists every Instagram account the signed-in user has connected — safe
 * fields only (no token material). Connection-only this round: username,
 * status, token expiry and a `needsReconnect` hint. Publishing quota fields
 * are intentionally absent (publishing is hidden).
 */
export async function GET() {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
  }

  const reconnectHorizon = new Date(Date.now() + 7 * 86400_000);

  const accounts = await prisma.instagramAccount.findMany({
    where: { userId: user.id },
    orderBy: { connectedAt: "asc" },
    select: {
      id: true,
      igUserId: true,
      username: true,
      profilePic: true,
      isProfessional: true,
      status: true,
      tokenExpiresAt: true,
      connectedAt: true,
    },
  });

  return NextResponse.json({
    ok: true,
    accounts: accounts.map((a) => ({
      ...a,
      // tokenExpiresAt is null for never-expiring Unified Login tokens —
      // only a finite expiry within 7 days needs a reconnect warning.
      needsReconnect:
        a.status === "DISCONNECTED" ||
        (a.tokenExpiresAt !== null && a.tokenExpiresAt <= reconnectHorizon),
    })),
  });
}
