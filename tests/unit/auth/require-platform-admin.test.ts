import { expect, test, vi } from "vitest";

const { redirect, state } = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  state: {
    user: null as { id: string; email: string } | null,
    allowed: false,
    rpcError: null as { message: string } | null,
  },
}));

vi.mock("next/navigation", () => ({
  redirect,
}));

vi.mock("../../../src/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: state.user } }),
    },
    rpc: async () => ({ data: state.allowed, error: state.rpcError }),
    from() {
      throw new Error("membership role must not grant platform admin");
    },
  }),
}));

import { AdminLayout } from "../../../src/app/(admin)/admin/layout";
import { requirePlatformAdmin } from "../../../src/lib/auth/require-platform-admin";

test("an organization owner without the platform grant is refused", async () => {
  state.user = { id: "owner-1", email: "owner@example.com" };
  state.allowed = false;
  state.rpcError = null;

  await expect(requirePlatformAdmin()).rejects.toMatchObject({
    name: "ApiError",
    code: "forbidden",
    status: 403,
  });
  expect(redirect).not.toHaveBeenCalled();
});

test("a signed-out caller is unauthenticated", async () => {
  state.user = null;
  state.allowed = false;
  state.rpcError = null;

  await expect(requirePlatformAdmin()).rejects.toMatchObject({
    code: "unauthenticated",
    status: 401,
  });
});

test("a failed grant lookup is refused", async () => {
  state.user = { id: "member-1", email: "member@example.com" };
  state.allowed = true;
  state.rpcError = { message: "unavailable" };

  await expect(requirePlatformAdmin()).rejects.toMatchObject({
    code: "forbidden",
    status: 403,
  });
});

test("the admin guard passes only when the grant lookup is true", async () => {
  state.user = { id: "operator-1", email: "operator@example.com" };
  state.allowed = true;
  state.rpcError = null;

  await expect(requirePlatformAdmin()).resolves.toEqual({
    userId: "operator-1",
    email: "operator@example.com",
  });
});

test("a signed-out visit to the admin console redirects to /sign-in", async () => {
  redirect.mockClear();
  state.user = null;
  state.allowed = false;
  state.rpcError = null;

  await expect(AdminLayout({ children: null })).rejects.toThrow("NEXT_REDIRECT:/sign-in");
  expect(redirect).toHaveBeenCalledWith("/sign-in");
});

test("a signed-in member without the grant is redirected to /projects", async () => {
  redirect.mockClear();
  state.user = { id: "owner-1", email: "owner@example.com" };
  state.allowed = false;
  state.rpcError = null;

  await expect(AdminLayout({ children: null })).rejects.toThrow("NEXT_REDIRECT:/projects");
  expect(redirect).toHaveBeenCalledWith("/projects");
});
