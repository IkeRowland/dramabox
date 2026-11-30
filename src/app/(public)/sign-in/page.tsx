"use client";

import { useActionState } from "react";
import {
  createAccount,
  signIn,
  type AuthActionState,
} from "./actions";

const initialState: AuthActionState = null;

function Field({
  id,
  label,
  type,
  autoComplete,
  name,
}: {
  id: string;
  label: string;
  type: "email" | "password";
  autoComplete: string;
  name: "email" | "password";
}) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <input
        id={id}
        name={name}
        type={type}
        autoComplete={autoComplete}
        className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-normal text-foreground outline-none focus:border-foreground dark:border-zinc-700"
      />
    </label>
  );
}

export default function SignInPage() {
  const [signInState, signInAction, signInPending] = useActionState(
    signIn,
    initialState,
  );
  const [createState, createAction, createPending] = useActionState(
    createAccount,
    initialState,
  );

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-10 px-6 py-16">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold tracking-tight">Sign in</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Create an account or sign in with your email and password.
        </p>
      </div>

      <form action={signInAction} className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Existing account</h2>
        <Field
          id="sign-in-email"
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
        />
        <Field
          id="sign-in-password"
          name="password"
          label="Password"
          type="password"
          autoComplete="current-password"
        />
        {signInState?.message ? (
          <p role="alert" className="text-sm">
            {signInState.message}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={signInPending}
          className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-60"
        >
          {signInPending ? "Signing in…" : "Sign in"}
        </button>
      </form>

      <form action={createAction} className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">Create account</h2>
        <Field
          id="create-email"
          name="email"
          label="Email"
          type="email"
          autoComplete="email"
        />
        <Field
          id="create-password"
          name="password"
          label="Password"
          type="password"
          autoComplete="new-password"
        />
        {createState?.message ? (
          <p role="alert" className="text-sm">
            {createState.message}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={createPending}
          className="rounded-md border border-foreground px-4 py-2 text-sm font-medium disabled:opacity-60"
        >
          {createPending ? "Creating account…" : "Create account"}
        </button>
      </form>
    </main>
  );
}
