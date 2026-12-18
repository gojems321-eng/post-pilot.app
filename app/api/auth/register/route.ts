import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { clientIpFromRequest, rateLimit } from "@/lib/rate-limit";

const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(128),
});

/**
 * POST /api/auth/register — creates a user account (real route; no demo
 * users, no "any credentials work"). Passwords are stored as bcrypt hashes.
 *
 * Guards:
 *  - SIGNUPS_ENABLED=false (or 0/no) closes public sign-up entirely — flip
 *    it in Vercel → Settings → Environment Variables once your own account
 *    exists. It is read per-request, so no redeploy is needed.
 *  - Rate limited per client IP: 5 attempts per 15 minutes.
 */
export async function POST(req: Request) {
  if (/^(false|0|no|off)$/i.test(process.env.SIGNUPS_ENABLED ?? "")) {
    return NextResponse.json(
      { ok: false, error: "Sign-ups are currently disabled. Ask the site owner for access." },
      { status: 403 }
    );
  }

  const ip = clientIpFromRequest(req);
  const rl = rateLimit(`register:${ip}`, 5, 15 * 60 * 1000);
  if (!rl.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: `Too many sign-up attempts. Please try again in ${Math.ceil(rl.retryAfterSec / 60)} minutes.`,
      },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return NextResponse.json(
      {
        ok: false,
        error:
          first?.path?.[0] === "password"
            ? "Password must be at least 8 characters."
            : "Please fill in name, a valid email and a password of at least 8 characters.",
      },
      { status: 400 }
    );
  }

  const { name, email, password } = parsed.data;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { ok: false, error: "An account with this email already exists. Please sign in." },
      { status: 409 }
    );
  }

  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.user.create({ data: { name, email, passwordHash } });

  return NextResponse.json({ ok: true }, { status: 201 });
}
