import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { LoginForm } from "@/components/auth/LoginForm";

/**
 * Login page — consistent with /signup and /settings (styles/postpilot.css,
 * Inter, one primary button). If your Stage 1 auth lives elsewhere, adjust
 * the authOptions import.
 */
export default async function LoginPage() {
  const session = await getServerSession(authOptions);
  if (session) redirect("/settings");

  // Public sign-ups can be closed with SIGNUPS_ENABLED=false (env var) —
  // the "Create one" link disappears but existing users can still sign in.
  const signupsEnabled = !/^(false|0|no|off)$/i.test(process.env.SIGNUPS_ENABLED ?? "");

  return (
    <main className="page">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand"><span className="brand-mark" aria-hidden="true">PP</span>PostPilot</span>
          <h1>Welcome back</h1>
          <p className="muted">Sign in to manage your connected Instagram accounts.</p>
        </div>

        <div className="card">
          <LoginForm />
        </div>

        {signupsEnabled && (
          <p className="auth-footer">
            No account yet? <Link href="/signup">Create one</Link>
          </p>
        )}
      </div>
    </main>
  );
}
