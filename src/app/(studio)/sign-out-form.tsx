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
        className="rounded-md border border-foreground px-3 py-1.5 text-sm font-medium disabled:opacity-60"
      >
        {pending ? "Signing out…" : "Sign out"}
      </button>
    </form>
  );
}
