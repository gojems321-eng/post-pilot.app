"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";

/**
 * Sign-up form. Creates the account via POST /api/auth/register, then signs
 * the user in with the NextAuth credentials provider.
 */
export function SignupForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not create the account. Please try again.");
        setBusy(false);
        return;
      }
      const login = await signIn("credentials", { email, password, redirect: false });
      if (!login || login.error) {
        setError("Account created — please sign in.");
        // Hard navigation: see note in LoginForm — router.push() after a
        // client-side sign-in can be swallowed by the router cache.
        window.location.assign("/login");
        return;
      }
      // Hard navigation guarantees the fresh session cookie is picked up
      // and the user always lands on /settings (no stuck-on-form cases).
      window.location.assign("/settings");
    } catch {
      setError("Something went wrong creating the account. Please try again.");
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
        <label htmlFor="signup-name">Name</label>
        <input
          id="signup-name"
          className="input"
          type="text"
          autoComplete="name"
          required
          placeholder="Your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="field">
        <label htmlFor="signup-email">Email</label>
        <input
          id="signup-email"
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
        <label htmlFor="signup-password">Password</label>
        <input
          id="signup-password"
          className="input"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          placeholder="At least 8 characters"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
        {busy ? "Creating account…" : "Create account"}
      </button>
    </form>
  );
}

export default SignupForm;
