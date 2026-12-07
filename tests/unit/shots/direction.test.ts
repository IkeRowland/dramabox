import { expect, test, vi } from "vitest";

const { state } = vi.hoisted(() => ({
  state: {
    rpcName: "",
    rpcArgs: null as Record<string, unknown> | null,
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
  accessFailureMessage: () => "You are not in an organization.",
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
                  data: {
                    id: "11111111-1111-4111-8111-111111111111",
                    organization_id: "org-1",
                    episode_id: "22222222-2222-4222-8222-222222222222",
                  },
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
      return { data: "11111111-1111-4111-8111-111111111111", error: null };
    },
  }),
}));

import { buildShotPrompt } from "../../../src/lib/prompts/build";
import { PUT } from "../../../src/app/api/shots/[shotId]/direction/route";
import {
  parseShotDirectionBody,
  proposeDirection,
  sceneStillMissingReason,
  type DirectionPerformer,
  type DirectionShot,
} from "../../../src/lib/shots/direction";

const picture = "Sub-shot 1. Ada stands by the door.\nSub-shot 2. Ben waits at the table.";

function performer(
  assetId: string,
  name: string,
  screenDirection: DirectionPerformer["screenDirection"] = null,
  lookTarget: string | null = null,
): DirectionPerformer {
  return { assetId, name, screenDirection, lookTarget };
}

function shot(overrides: Partial<DirectionShot> & Pick<DirectionShot, "id" | "number">): DirectionShot {
  return {
    description: picture,
    cameraSide: null,
    status: "draft",
    blockReason: null,
    sceneStillApproved: true,
    performers: [performer("ada", "Ada"), performer("ben", "Ben")],
    ...overrides,
  };
}

function writeFor(proposal: ReturnType<typeof proposeDirection>[number], assetId: string) {
  return proposal.performers.find((item) => item.assetId === assetId);
}

test("a still-less shot proposes nothing", () => {
  const [proposal] = proposeDirection([
    shot({ id: "shot-1", number: 1, sceneStillApproved: false }),
  ]);
  expect(proposal?.blocked).toBe(true);
  expect(proposal?.reason).toBe(sceneStillMissingReason);
  expect(proposal?.reason).toBe("The scene still is not approved.");
  expect(proposal?.cameraSide).toBeNull();
  expect(proposal?.performers.every((item) => item.screenDirection === null && item.lookTarget === null)).toBe(
    true,
  );
});

test("two performers with no look words face each other and the next adjacent shot reverses", () => {
  const [first, second, later] = proposeDirection([
    shot({ id: "shot-1", number: 1, performers: [performer("ben", "Ben"), performer("ada", "Ada")] }),
    shot({ id: "shot-2", number: 2, performers: [performer("ada", "Ada"), performer("ben", "Ben")] }),
    shot({ id: "shot-4", number: 4 }),
  ]);

  expect(first?.cameraSide).toBe("a");
  expect(writeFor(first!, "ada")).toEqual({ assetId: "ada", screenDirection: "left", lookTarget: "Ben" });
  expect(writeFor(first!, "ben")).toEqual({ assetId: "ben", screenDirection: "right", lookTarget: "Ada" });
  expect(second?.cameraSide).toBe("b");
  expect(writeFor(second!, "ada")).toEqual({ assetId: "ada", screenDirection: "right", lookTarget: "Ben" });
  expect(writeFor(second!, "ben")).toEqual({ assetId: "ben", screenDirection: "left", lookTarget: "Ada" });
  expect(later?.cameraSide).toBe("a");
  expect(writeFor(later!, "ada")?.screenDirection).toBe("left");

  const again = proposeDirection([
    shot({
      id: "shot-1",
      number: 1,
      cameraSide: "a",
      performers: [performer("ada", "Ada", "left", "Ben"), performer("ben", "Ben", "right", "Ada")],
    }),
    shot({
      id: "shot-2",
      number: 2,
      cameraSide: "b",
      performers: [performer("ada", "Ada", "right", "Ben"), performer("ben", "Ben", "left", "Ada")],
    }),
  ]);
  expect(again[0]?.cameraSide).toBeNull();
  expect(again[1]?.cameraSide).toBeNull();
  expect(again.every((item) => item.performers.every((row) => row.screenDirection === null && row.lookTarget === null))).toBe(
    true,
  );
});

test("a saved looks left is not overwritten", () => {
  const [first] = proposeDirection([
    shot({
      id: "shot-1",
      number: 1,
      description: "Sub-shot 1. Ada looks left.\nSub-shot 2. The door stays shut.",
      performers: [performer("ada", "Ada")],
    }),
  ]);
  expect(writeFor(first!, "ada")?.screenDirection).toBe("left");

  const [second] = proposeDirection([
    shot({
      id: "shot-1",
      number: 1,
      description: "Sub-shot 1. Ada looks right.\nSub-shot 2. The door stays shut.",
      performers: [performer("ada", "Ada", "left")],
    }),
  ]);
  expect(writeFor(second!, "ada")?.screenDirection).toBeNull();
});

test("look words set screen direction and look target", () => {
  const [proposal] = proposeDirection([
    shot({
      id: "shot-1",
      number: 1,
      description: "Sub-shot 1. Ada looks at the camera.\nSub-shot 2. Ben looks at Ada.",
      performers: [performer("ada", "Ada"), performer("ben", "Ben")],
    }),
  ]);
  expect(writeFor(proposal!, "ada")).toEqual({
    assetId: "ada",
    screenDirection: "camera",
    lookTarget: "camera",
  });
  expect(writeFor(proposal!, "ben")).toEqual({
    assetId: "ben",
    screenDirection: null,
    lookTarget: "Ada",
  });
  expect(proposal?.cameraSide).toBe("a");
});

test("buildShotPrompt leaves out the sound note and spoken words", () => {
  const soundCue = "door slam";
  const spoken = 'Ada says: "We leave tonight."';
  const description = "Sub-shot 1. Ada stands by the door.\nSub-shot 2. Ben waits at the table.";
  const prompt = buildShotPrompt(description, 9000, ["Ada", "Ben"], "Room", []);
  expect(soundCue).toBe("door slam");
  expect(spoken).toContain("says:");
  expect(prompt).not.toContain(soundCue);
  expect(prompt).not.toContain("says:");
  expect(prompt).not.toContain("We leave tonight.");
  expect(prompt.split("\n").map((line) => line.slice(0, line.indexOf(" ")))).toEqual(["0-3", "3-6", "6-9"]);
});

test("an unknown direction field is rejected before save", async () => {
  const rejected = parseShotDirectionBody({
    cameraSide: "a",
    performers: [],
    soundCue: "door slam",
    directionOverride: true,
  });
  expect(rejected.ok).toBe(false);

  const shotId = "11111111-1111-4111-8111-111111111111";
  const response = await PUT(
    new Request(`http://localhost/api/shots/${shotId}/direction`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cameraSide: "a",
        performers: [],
        soundCue: "door slam",
        extra: true,
      }),
    }),
    { params: Promise.resolve({ shotId }) },
  );
  expect(response.status).toBe(400);
  const body = (await response.json()) as { error: { code: string; message: string } };
  expect(body.error.code).toBe("validation");
  expect(body.error.message).toBe("Check the text and try again.");
  expect(state.rpcName).toBe("");
});

test("a direction save clears the hand prompt through save_shot_direction", async () => {
  const shotId = "11111111-1111-4111-8111-111111111111";
  const response = await PUT(
    new Request(`http://localhost/api/shots/${shotId}/direction`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cameraSide: "b",
        performers: [{ assetId: "33333333-3333-4333-8333-333333333333", screenDirection: "left", lookTarget: "Ben" }],
        soundCue: "door slam",
      }),
    }),
    { params: Promise.resolve({ shotId }) },
  );
  expect(response.status).toBe(200);
  expect(state.rpcName).toBe("save_shot_direction");
  expect(state.rpcArgs).toEqual({
    shot_id: shotId,
    camera_side: "b",
    performers: [{ assetId: "33333333-3333-4333-8333-333333333333", screenDirection: "left", lookTarget: "Ben" }],
    sound_cue: "door slam",
  });
});
