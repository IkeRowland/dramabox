"use client";

import { useActionState } from "react";
import { signOut, type SignOutState } from "./actions";

const initialState: SignOutState = null;

export function SignOutForm() {
  const [state, action, pending] = useActionState(signOut, initialState);

  return (
    <form action={action} className="flex items-center gap-3">
      <input type="hidden" name="intent" value="sign-out" />
      {state?.message ? (
        <p role="alert" className="text-sm">
          {state.message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-9 items-center rounded-pill px-3 text-sm font-medium text-text-muted hover:bg-raised-3 hover:text-text disabled:opacity-60"
      >
        {pending ? "Signing out…" : "Sign out"}
      </button>
    </form>
  );
}
