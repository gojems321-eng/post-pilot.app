import { NextResponse } from "next/server";
import { assertCronAuth } from "@/lib/cron-auth";
import { runTokenMaintenance } from "@/lib/token-maintenance";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET|POST /api/cron/refresh-tokens — daily token maintenance.
 * Policy lives in lib/token-maintenance.ts (tested): valid tokens ≥24h old
 * expiring within 30 days are refreshed; expired tokens are marked
 * DISCONNECTED (refresh would fail) and the user is emailed to reconnect.
 */
async function handle(req: Request) {
  const denied = assertCronAuth(req);
  if (denied) return denied;

  const summary = await runTokenMaintenance();
  return NextResponse.json({ ok: true, ...summary });
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  return handle(req);
}
