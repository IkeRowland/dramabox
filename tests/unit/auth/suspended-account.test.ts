import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { suspendedAccountCopy } from "../../../src/lib/auth/require-member";

const { redirect, state } = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  state: {
    user: null as { id: string } | null,
    suspended: false as boolean | null,
    rpcError: null as { message: string } | null,
    memberships: [] as Array<{ organization_id: string; user_id: string; role: string }>,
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
    rpc: async () => ({ data: state.suspended, error: state.rpcError }),
    from() {
      return {
        select() {
          return {
            eq: async () => ({ data: state.memberships, error: null }),
          };
        },
      };
    },
  }),
}));

import { requireMember } from "../../../src/lib/auth/require-member";
import { StudioLayout } from "../../../src/app/(studio)/layout";

test("a suspended member fails requireMember while the session is still present", async () => {
  state.user = { id: "member-1" };
  state.suspended = true;
  state.rpcError = null;
  state.memberships = [
    { organization_id: "org-1", user_id: "member-1", role: "member" },
  ];

  await expect(requireMember()).rejects.toMatchObject({
    name: "ApiError",
    code: "suspended",
    status: 403,
    message: suspendedAccountCopy,
  });
  expect(redirect).not.toHaveBeenCalled();
});

test("an active member still passes requireMember", async () => {
  state.user = { id: "member-1" };
  state.suspended = false;
  state.rpcError = null;
  state.memberships = [
    { organization_id: "org-1", user_id: "member-1", role: "member" },
  ];

  await expect(requireMember()).resolves.toEqual({
    userId: "member-1",
    organizationId: "org-1",
    role: "member",
  });
});

test("the studio layout explains suspension and does not send the member to sign-in", async () => {
  redirect.mockClear();
  state.user = { id: "member-1" };
  state.suspended = true;
  state.rpcError = null;

  const view = await StudioLayout({ children: "projects" });
  const html = renderToStaticMarkup(view);
  expect(html).toContain(suspendedAccountCopy);
  expect(html).not.toContain("projects");
  expect(redirect).not.toHaveBeenCalled();
});
