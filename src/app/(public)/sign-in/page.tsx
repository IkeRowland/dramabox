"use client";

import { useActionState } from "react";
import { DramaBoxMark } from "../../../components/studio/DramaBoxMark";
import { PrimaryButton } from "../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../components/ui/SecondaryButton";
import { TextField } from "../../../components/ui/TextField";
import { createAccount, signIn, type AuthActionState } from "./actions";

const initialState: AuthActionState = null;

export default function SignInPage() {
  const [signInState, signInAction, signInPending] = useActionState(signIn, initialState);
  const [createState, createAction, createPending] = useActionState(createAccount, initialState);

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-[400px] flex-col gap-6 rounded-dialog border border-border bg-raised p-6 shadow-card">
        <h1 className="sr-only">Sign in</h1>
        <DramaBoxMark />

        <form action={signInAction} className="flex flex-col gap-4">
          <h2 className="text-base font-bold tracking-[-0.02em] text-text">Existing account</h2>
          <TextField
            id="sign-in-email"
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
          />
          <TextField
            id="sign-in-password"
            name="password"
            label="Password"
            type="password"
            autoComplete="current-password"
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

        <form action={createAction} className="flex flex-col gap-4">
          <h2 className="text-base font-bold tracking-[-0.02em] text-text">Create account</h2>
          <TextField
            id="create-email"
            name="email"
            label="Email"
            type="email"
            autoComplete="email"
          />
          <TextField
            id="create-password"
            name="password"
            label="Password"
            type="password"
            autoComplete="new-password"
          />
          {createState?.message ? (
            <p role="alert" className="text-sm text-danger">
              {createState.message}
            </p>
          ) : null}
          <SecondaryButton type="submit" disabled={createPending} className="w-full">
            {createPending ? "Creating account…" : "Create account"}
          </SecondaryButton>
        </form>
      </div>
    </main>
  );
}
