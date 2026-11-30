"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "../../../lib/supabase/server";

const credentialsSchema = z.strictObject({
  email: z.email(),
  password: z.string(),
});

export type AuthActionState = {
  message: string;
} | null;

const signedInProjectPath = "/projects/demo";

function validationMessage(error: z.ZodError): string {
  if (error.issues.some((issue) => issue.code === "unrecognized_keys")) {
    return "The form included a field that is not allowed.";
  }

  const field = error.issues[0]?.path[0];
  if (field === "email") {
    return "Enter a valid email address.";
  }
  if (field === "password") {
    return "Enter a password.";
  }
  return "Enter an email and a password.";
}

function readCredentials(
  formData: FormData,
): { ok: true; email: string; password: string } | { ok: false; message: string } {
  const input: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    // Next.js adds these hidden inputs to carry the Server Function id.
    if (key.startsWith("$ACTION_")) continue;
    input[key] = value;
  }

  const parsed = credentialsSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: validationMessage(parsed.error) };
  }

  return {
    ok: true,
    email: parsed.data.email,
    password: parsed.data.password,
  };
}

async function appOrigin(): Promise<string> {
  const headerStore = await headers();
  const host = headerStore.get("x-forwarded-host") ?? headerStore.get("host");
  if (!host || host === "localhost:3000") {
    return "http://localhost:3000";
  }
  const proto = headerStore.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

export async function signIn(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const credentials = readCredentials(formData);
  if (!credentials.ok) {
    return { message: `Sign-in failed. ${credentials.message}` };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: credentials.email,
    password: credentials.password,
  });

  if (error) {
    return { message: `Sign-in failed. ${error.message}` };
  }

  redirect(signedInProjectPath);
}

export async function createAccount(
  _previous: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const credentials = readCredentials(formData);
  if (!credentials.ok) {
    return { message: `Account was not created. ${credentials.message}` };
  }

  const supabase = await createClient();
  const origin = await appOrigin();
  const { data, error } = await supabase.auth.signUp({
    email: credentials.email,
    password: credentials.password,
    options: {
      emailRedirectTo: `${origin}/sign-in`,
    },
  });

  if (error) {
    return { message: `Account was not created. ${error.message}` };
  }

  if (!data.session) {
    return {
      message: "Account created. Confirm your email, then sign in.",
    };
  }

  redirect(signedInProjectPath);
}
