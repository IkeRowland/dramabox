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
    error.code === "unauthenticated"
      ? "You need to sign in."
      : "You are not in an organization.",
  requireMember: async () => ({
    userId: "user-1",
    organizationId: "org-1",
    role: "member" as const,
  }),
}));

vi.mock("../../../src/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.rpcName = name;
      state.rpcArgs = args;
      return state.rpcResult;
    },
  }),
}));

import { POST } from "../../../src/app/api/projects/route";

const styleId = "11111111-1111-4111-8111-111111111111";

function post(body: unknown): Promise<Response> {
  return POST(
    new Request("http://localhost/api/projects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

async function errorMessage(response: Response): Promise<string> {
  const json = (await response.json()) as { error?: { message?: string } };
  return json.error?.message ?? "";
}

test("create project accepts a visual style id and rejects a copied name or fragment", async () => {
  state.rpcResult = { data: "project-1", error: null };

  const created = await post({
    name: "Night train",
    visualStyleId: styleId,
    aspectRatio: "16:9",
  });
  expect(created.status).toBe(201);
  expect(await created.json()).toEqual({ id: "project-1" });
  expect(state.rpcName).toBe("create_project");
  expect(state.rpcArgs).toEqual({
    name: "Night train",
    aspect_ratio: "16:9",
    visual_style_id: styleId,
    genre: null,
    logline: null,
  });

  const copied = await post({
    name: "Night train",
    visualStyleName: "Ink wash",
    promptFragment: "flat ink wash",
    aspectRatio: "16:9",
  });
  expect(copied.status).toBe(400);
  expect(await errorMessage(copied)).toBe("The form included a field that is not allowed.");

  const blankName = await post({
    name: "  ",
    visualStyleId: styleId,
    aspectRatio: "16:9",
  });
  expect(blankName.status).toBe(400);
  expect(await errorMessage(blankName)).toBe("Enter a project name.");

  const badRatio = await post({
    name: "Night train",
    visualStyleId: styleId,
    aspectRatio: "1:1",
  });
  expect(badRatio.status).toBe(400);
  expect(await errorMessage(badRatio)).toBe("Choose 16:9 or 9:16.");

  const blankStyle = await post({
    name: "Night train",
    visualStyleId: "",
    aspectRatio: "16:9",
  });
  expect(blankStyle.status).toBe(400);
  expect(await errorMessage(blankStyle)).toBe("That visual style is not available.");
});

test("a blank visual style prompt is not ready", async () => {
  state.rpcResult = { data: null, error: { message: "style_not_ready" } };
  const refused = await post({
    name: "Night train",
    visualStyleId: styleId,
    aspectRatio: "16:9",
  });
  expect(refused.status).toBe(400);
  expect(await errorMessage(refused)).toBe("That visual style is not ready.");
});

test("a refused visual style is forbidden and creates nothing", async () => {
  state.rpcResult = { data: null, error: { message: "forbidden" } };
  const refused = await post({
    name: "Night train",
    visualStyleId: styleId,
    aspectRatio: "9:16",
  });
  expect(refused.status).toBe(403);
  expect(await errorMessage(refused)).toBe("That visual style is not available.");
  expect(state.rpcArgs).toMatchObject({ visual_style_id: styleId });
});
