import { expect, test, vi } from "vitest";

const { state } = vi.hoisted(() => ({
  state: {
    rpcName: "",
    rpcArgs: null as Record<string, unknown> | null,
    rpcResult: {
      data: null as string | null,
      error: null as { message: string } | null,
    },
  },
}));

vi.mock("next/cache", () => ({
  revalidatePath() {
    return undefined;
  },
}));

vi.mock("../../../src/lib/auth/require-member", () => ({
  ApiError: class ApiError extends Error {
    readonly code: "unauthenticated" | "forbidden" | "suspended";
    readonly status: 401 | 403;

    constructor(code: "unauthenticated" | "forbidden" | "suspended", status: 401 | 403) {
      super(code);
      this.name = "ApiError";
      this.code = code;
      this.status = status;
    }
  },
  publicAccessCode: (error: { code: string }) =>
    error.code === "unauthenticated" ? "unauthenticated" : "forbidden",
  accessFailureMessage: (error: { code: string }) =>
    error.code === "unauthenticated" ? "You need to sign in." : "You are not in an organization.",
  requireMember: async () => ({
    userId: "user-1",
    organizationId: "org-1",
    role: "member" as const,
  }),
}));

vi.mock("../../../src/lib/supabase/server", () => ({
  createClient: async () => ({
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({
                  data: { id: "11111111-1111-4111-8111-111111111111", organization_id: "org-1" },
                  error: null,
                }),
              };
            },
          };
        },
      };
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.rpcName = name;
      state.rpcArgs = args;
      return state.rpcResult;
    },
  }),
}));

import { DELETE, POST } from "../../../src/app/api/episodes/[episodeId]/bridge/route";

const episodeId = "11111111-1111-4111-8111-111111111111";
const afterShotId = "22222222-2222-4222-8222-222222222222";
const bridgeShotId = "33333333-3333-4333-8333-333333333333";

function post(body: unknown): Promise<Response> {
  return POST(
    new Request(`http://localhost/api/episodes/${episodeId}/bridge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ episodeId }) },
  );
}

function remove(body: unknown): Promise<Response> {
  return DELETE(
    new Request(`http://localhost/api/episodes/${episodeId}/bridge`, {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ episodeId }) },
  );
}

test("the bridge route confirms one shot and can remove it", async () => {
  state.rpcResult = { data: bridgeShotId, error: null };
  const created = await post({ afterShotId });
  expect(created.status).toBe(201);
  expect(await created.json()).toEqual({ shotId: bridgeShotId });
  expect(state.rpcName).toBe("insert_bridge");
  expect(state.rpcArgs).toEqual({ p_episode_id: episodeId, p_after_shot_id: afterShotId });

  const rejected = await post({ afterShotId, extra: true });
  expect(rejected.status).toBe(400);

  state.rpcResult = { data: bridgeShotId, error: null };
  const deleted = await remove({ shotId: bridgeShotId });
  expect(deleted.status).toBe(200);
  expect(state.rpcName).toBe("delete_bridge");
  expect(state.rpcArgs).toEqual({ p_shot_id: bridgeShotId });
});
