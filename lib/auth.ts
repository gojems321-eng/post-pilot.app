import type { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma";
import { clientIpFromRequest, rateLimit } from "./rate-limit";

/**
 * NextAuth configuration (credentials provider).
 * Sign-up goes through POST /api/auth/register, which stores a bcrypt hash;
 * this provider verifies it at sign-in time. Password hashes and Instagram
 * tokens never leave the server.
 *
 * Sign-in is rate limited per client IP (10 attempts / 5 minutes) inside
 * authorize() so brute-force attempts are cut off before bcrypt compare.
 */
export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  secret: process.env.NEXTAUTH_SECRET,
  providers: [
    CredentialsProvider({
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        const email = credentials?.email?.trim().toLowerCase();
        const password = credentials?.password;
        if (!email || !password) return null;

        const ip = clientIpFromRequest(req as Request);
        const rl = rateLimit(`login:${ip}`, 10, 5 * 60 * 1000);
        if (!rl.ok) return null;

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user?.passwordHash) return null;
        const valid = await bcrypt.compare(password, user.passwordHash);
        if (!valid) return null;

        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user?.id) token.sub = user.id;
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.sub) {
        (session.user as { id?: string }).id = token.sub;
      }
      return session;
    },
  },
};
