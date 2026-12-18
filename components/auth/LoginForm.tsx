"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";

/**
 * Login form (NextAuth credentials provider). Styled by styles/postpilot.css;
 * loading, error and success states are always rendered as text, and the
 * submit button is the view's single primary button.
 */
export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await signIn("credentials", { email, password, redirect: false });
      if (!res || res.error) {
        setError("Incorrect email or password. Please try again.");
        setBusy(false);
        return;
      }
      // Hard navigation on purpose: router.push() after a client-side
      // sign-in is intermittently swallowed by the App Router cache and
      // the user stays stuck on /login. A full page load always picks up
      // the fresh session cookie.
      window.location.assign("/settings");
    } catch {
      setError("Something went wrong signing in. Please try again.");
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={onSubmit} aria-busy={busy}>
      {error && (
        <p role="alert" className="banner banner-err form-error">
          <span className="banner-text">{error}</span>
        </p>
      )}
      <div className="field">
        <label htmlFor="login-email">Email</label>
        <input
          id="login-email"
          className="input"
          type="email"
          autoComplete="email"
          required
          placeholder="you@company.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="login-password">Password</label>
        <input
          id="login-password"
          className="input"
          type="password"
          autoComplete="current-password"
          required
          placeholder="Your password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

export default LoginForm;
