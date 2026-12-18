import { NextResponse } from "next/server";
import { requireUser } from "@/lib/session";
import { disconnectAccount } from "@/lib/accounts";
import { accountIdSchema, pauseBodySchema, zodMessage } from "@/lib/validation";

/**
 * POST /api/ig/accounts/[id]/disconnect
 * Body (optional): { pauseScheduled?: boolean }
 *
 * First call without pauseScheduled returns 409 + requiresConfirmation when
 * the account has scheduled posts (the UI warns and asks). Second call with
 * pauseScheduled=true disconnects: wipes the token, marks the account
 * DISCONNECTED, and pauses its scheduled posts (status PAUSED, schedule
 * preserved) so they can be reassigned or resumed after reconnecting.
 */
export async function POST(
  req: Request,
  context: { params: { id: string } } // Next.js 14 style; see README for Next 15
) {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Not authenticated" }, { status: 401 });
  }

  const parsedId = accountIdSchema.safeParse(context.params);
  if (!parsedId.success) {
    return NextResponse.json({ ok: false, error: zodMessage(parsedId.error) }, { status: 400 });
  }

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {}; // empty body is fine — treated as "ask for confirmation first"
  }
  const parsedBody = pauseBodySchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json({ ok: false, error: zodMessage(parsedBody.error) }, { status: 400 });
  }

  const result = await disconnectAccount(user.id, parsedId.data.id, {
    pauseScheduled: parsedBody.data.pauseScheduled,
  });
  return NextResponse.json(result.payload, { status: result.httpStatus });
}
