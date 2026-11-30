import { expect, test, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({
  redirect,
}));

vi.mock("../../../src/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: null } }),
    },
  }),
}));

import { StudioLayout } from "../../../src/app/(studio)/layout";

test("unauthenticated studio guard redirects to /sign-in", async () => {
  await expect(StudioLayout({ children: null })).rejects.toThrow(
    "NEXT_REDIRECT:/sign-in",
  );
  expect(redirect).toHaveBeenCalledWith("/sign-in");
});
