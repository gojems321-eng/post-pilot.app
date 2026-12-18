import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth"; // created in Stage 1 (NextAuth config)
import { prisma } from "./prisma";

/**
 * Resolves the signed-in user from the NextAuth session. Returns null when
 * unauthenticated — callers respond with 401. Includes ALL connected
 * Instagram accounts (with the ENCRYPTED tokens; decrypt only at publish
 * time) — a user can connect several IG accounts.
 */
export async function requireUser() {
  const session = await getServerSession(authOptions);
  const email = session?.user?.email;
  if (!email) return null;
  return prisma.user.findUnique({
    where: { email },
    include: { instagramAccounts: true },
  });
}
