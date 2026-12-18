import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { SignupForm } from "@/components/auth/SignupForm";

/**
 * Sign-up page — same visual system as /login and /settings. Publishes
 * nothing; after signup the user lands on /settings to connect Instagram.
 */
export default async function SignupPage() {
  const session = await getServerSession(authOptions);
  if (session) redirect("/settings");

  return (
    <main className="page">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand"><span className="brand-mark" aria-hidden="true">PP</span>PostPilot</span>
          <h1>Create your account</h1>
          <p className="muted">Connect professional Instagram accounts and manage them in one place.</p>
        </div>

        <div className="card">
          <SignupForm />
        </div>

        <p className="auth-footer">
          Already have an account? <Link href="/login">Sign in</Link>
        </p>
      </div>
    </main>
  );
}
