import { expect, test, vi } from "vitest";

const { redirect, signInWithPassword, signUp } = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  signInWithPassword: vi.fn(async () => ({ error: null })),
  signUp: vi.fn(async () => ({
    data: { session: { access_token: "session" } },
    error: null,
  })),
}));

vi.mock("next/navigation", () => ({
  redirect,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
}));

vi.mock("../../../src/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword,
      signUp,
    },
  }),
}));

import { createAccount, signIn } from "../../../src/app/(public)/sign-in/actions";

function credentials(): FormData {
  const form = new FormData();
  form.set("email", "creator@example.com");
  form.set("password", "password");
  return form;
}

test("sign-in lands on the project list", async () => {
  await expect(signIn(null, credentials())).rejects.toThrow("NEXT_REDIRECT:/projects");
  expect(redirect).toHaveBeenCalledWith("/projects");
});

test("account creation with a session lands on the project list", async () => {
  await expect(createAccount(null, credentials())).rejects.toThrow(
    "NEXT_REDIRECT:/projects",
  );
  expect(redirect).toHaveBeenCalledWith("/projects");
});
