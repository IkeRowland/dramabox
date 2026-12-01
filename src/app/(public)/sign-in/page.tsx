"use client";

import Link from "next/link";
import { useActionState } from "react";
import { PrimaryButton } from "../../../components/ui/PrimaryButton";
import { TextField } from "../../../components/ui/TextField";
import { AuthFrame } from "../auth-frame";
import { signIn, type AuthActionState } from "./actions";

const initialState: AuthActionState = null;

export default function SignInPage() {
  const [signInState, signInAction, signInPending] = useActionState(signIn, initialState);

  return (
    <AuthFrame>
      <form action={signInAction} className="flex flex-col gap-4">
        <h1 className="text-base font-bold tracking-[-0.02em] text-text">Sign in</h1>
        <TextField
          id="sign-in-email"
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          autoFocus
          required
        />
        <TextField
          id="sign-in-password"
          name="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          required
        />
        {signInState?.message ? (
          <p role="alert" className="text-sm text-danger">
            {signInState.message}
          </p>
        ) : null}
        <PrimaryButton type="submit" disabled={signInPending} className="w-full">
          {signInPending ? "Signing in…" : "Sign in"}
        </PrimaryButton>
      </form>
      <p className="text-sm text-text-muted">
        Need an account?{" "}
        <Link
          href="/sign-up"
          className="font-medium text-accent underline-offset-2 hover:underline focus-visible:rounded-small focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Create account
        </Link>
      </p>
    </AuthFrame>
  );
}
