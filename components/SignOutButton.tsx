"use client";

import { signOut } from "next-auth/react";

/** Quiet neutral button (never a second primary on the view). */
export function SignOutButton() {
  return (
    <button className="btn btn-secondary btn-sm" onClick={() => signOut({ callbackUrl: "/login" })}>
      Sign out
    </button>
  );
}

export default SignOutButton;
