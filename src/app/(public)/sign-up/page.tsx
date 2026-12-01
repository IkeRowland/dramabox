"use client";

import Link from "next/link";
import { useActionState } from "react";
import { PrimaryButton } from "../../../components/ui/PrimaryButton";
import { TextField } from "../../../components/ui/TextField";
import { AuthFrame } from "../auth-frame";
import { createAccount, type AuthActionState } from "../sign-in/actions";

const initialState: AuthActionState = null;

export default function SignUpPage() {
  const [createState, createAction, createPending] = useActionState(createAccount, initialState);

  return (
    <AuthFrame>
      <form action={createAction} className="flex flex-col gap-4">
        <h1 className="text-base font-bold tracking-[-0.02em] text-text">Create account</h1>
        <TextField
          id="create-email"
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
          autoFocus
          required
        />
        <TextField
          id="create-password"
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          required
        />
        {createState?.message ? (
          <p role="alert" className="text-sm text-danger">
            {createState.message}
          </p>
        ) : null}
        <PrimaryButton type="submit" disabled={createPending} className="w-full">
          {createPending ? "Creating account…" : "Create account"}
        </PrimaryButton>
      </form>
      <p className="text-sm text-text-muted">
        Already have an account?{" "}
        <Link
          href="/sign-in"
          className="font-medium text-accent underline-offset-2 hover:underline focus-visible:rounded-small focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Sign in
        </Link>
      </p>
    </AuthFrame>
  );
}
