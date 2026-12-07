import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import { enqueue } from "../../../src/lib/jobs/enqueue";
import { applyEpisodeEyeline } from "../../../src/lib/shots/apply-eyeline";
import {
  applyDirectionOverride,
  eyelineBlock,
  eyelineWrites,
  proposeDirection,
  sameWayReason,
  splitReverseReason,
  type DirectionPerformer,
  type DirectionShot,
} from "../../../src/lib/shots/direction";
import type { ProductionShot } from "../../../src/lib/shots/production";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const ada = "ada";
const ben = "ben";

function performer(
  assetId: string,
  name: string,
  screenDirection: DirectionPerformer["screenDirection"] = "left",
  lookTarget: string | null = "Ben",
): DirectionPerformer {
  return { assetId, name, screenDirection, lookTarget };
}

function shot(overrides: Partial<DirectionShot> & Pick<DirectionShot, "id" | "number">): DirectionShot {
  return {
    description: "Sub-shot 1. Ada faces Ben.\nSub-shot 2. Ben faces Ada.",
    cameraSide: "a",
    status: "draft",
    blockReason: null,
    sceneStillApproved: true,
    performers: [performer(ada, "Ada", "left", "Ben"), performer(ben, "Ben", "left", "Ada")],
    ...overrides,
  };
}

function pair(): [DirectionShot, DirectionShot] {
  return [
    shot({ id: "shot-1", number: 1 }),
    shot({ id: "shot-2", number: 2, cameraSide: "b" }),
  ];
}

test("two adjacent shots that both look left are blocked, and a third look target clears them", () => {
  const blocked = eyelineBlock(pair());
  expect(blocked.map((item) => item.blocked)).toEqual([true, true]);
  expect(blocked.map((item) => item.reason)).toEqual([sameWayReason, sameWayReason]);
  expect(sameWayReason).toBe("Both faces look the same way.");

  const lookingAtCara = eyelineBlock([
    shot({
      id: "shot-1",
      number: 1,
      performers: [performer(ada, "Ada", "left", "Cara"), performer(ben, "Ben", "left", "Ada")],
    }),
    shot({
      id: "shot-2",
      number: 2,
      performers: [performer(ada, "Ada", "left", "Ben"), performer(ben, "Ben", "left", "Ada")],
    }),
  ]);
  expect(lookingAtCara.every((item) => item.blocked === false && item.reason === null)).toBe(true);
});

test("a reverse left inside one description is blocked until it is split", () => {
  const [only] = eyelineBlock([
    shot({
      id: "shot-1",
      number: 1,
      description: "Sub-shot 1. Ada waits.\nCut: reverse\nSub-shot 2. Ben answers.",
      performers: [performer(ada, "Ada", "left", "Ben")],
    }),
  ]);
  expect(only?.blocked).toBe(true);
  expect(only?.reason).toBe(splitReverseReason);
  expect(splitReverseReason).toBe("Split the reverse into its own segment.");

  const closeUp = eyelineBlock([
    shot({
      id: "shot-9",
      number: 9,
      description: "Cut: close-up",
      performers: [],
    }),
  ]);
  expect(closeUp[0]?.reason).toBe(splitReverseReason);
});

test("the same two performers are a pair in either order, and a gap is not adjacent", () => {
  const reversedIds = eyelineBlock([
    shot({
      id: "shot-1",
      number: 1,
      performers: [performer(ben, "Ben", "right", "Ada"), performer(ada, "Ada", "right", "Ben")],
    }),
    shot({
      id: "shot-2",
      number: 2,
      performers: [performer(ada, "Ada", "right", "Ben"), performer(ben, "Ben", "right", "Ada")],
    }),
  ]);
  expect(reversedIds.every((item) => item.reason === sameWayReason)).toBe(true);

  const gap = eyelineBlock([
    shot({ id: "shot-1", number: 1 }),
    shot({ id: "shot-3", number: 3 }),
  ]);
  expect(gap.every((item) => item.blocked === false)).toBe(true);

  const opposite = eyelineBlock([
    shot({
      id: "shot-1",
      number: 1,
      performers: [performer(ada, "Ada", "left", "Ben"), performer(ben, "Ben", "right", "Ada")],
    }),
    shot({
      id: "shot-2",
      number: 2,
      performers: [performer(ada, "Ada", "right", "Ben"), performer(ben, "Ben", "left", "Ada")],
    }),
  ]);
  expect(opposite.every((item) => item.blocked === false)).toBe(true);
});

test("camera is not a third performer, and a stored reverse from the proposal is not blocked", () => {
  const atCamera = eyelineBlock([
    shot({
      id: "shot-1",
      number: 1,
      performers: [performer(ada, "Ada", "left", "camera"), performer(ben, "Ben", "left", "camera")],
    }),
    shot({ id: "shot-2", number: 2 }),
  ]);
  expect(atCamera.every((item) => item.reason === sameWayReason)).toBe(true);

  const bases = [
    shot({
      id: "shot-1",
      number: 1,
      cameraSide: null,
      performers: [performer(ada, "Ada", null, null), performer(ben, "Ben", null, null)],
    }),
    shot({
      id: "shot-2",
      number: 2,
      cameraSide: null,
      performers: [performer(ben, "Ben", null, null), performer(ada, "Ada", null, null)],
    }),
  ];
  const proposals = proposeDirection(bases);
  const applied = bases.map((item, index) => {
    const proposal = proposals[index];
    return {
      ...item,
      performers: item.performers.map((person) => {
        const write = proposal?.performers.find((row) => row.assetId === person.assetId);
        return {
          ...person,
          screenDirection: person.screenDirection ?? write?.screenDirection ?? null,
          lookTarget: person.lookTarget ?? write?.lookTarget ?? null,
        };
      }),
    };
  });
  expect(eyelineBlock(applied).every((item) => item.blocked === false)).toBe(true);
});

test("a failing pair becomes blocked, a draft stays a draft, and a later status stays put", () => {
  const [first, second] = pair();
  if (!first || !second) throw new Error("missing pair");
  const blocked = eyelineWrites([
    { ...first, directionOverride: false, draft: false },
    { ...second, directionOverride: true, draft: false },
  ]);
  expect(blocked).toEqual([
    {
      shotId: "shot-1",
      status: "blocked",
      blockReason: sameWayReason,
      directionOverride: false,
    },
    {
      shotId: "shot-2",
      status: "blocked",
      blockReason: sameWayReason,
      directionOverride: true,
    },
  ]);

  const stillDraft = eyelineWrites([
    { ...first, directionOverride: false, draft: true },
    { ...second, directionOverride: false, draft: true },
  ]);
  expect(stillDraft).toEqual([]);

  const kept = eyelineWrites([
    { ...first, status: "still_approved", directionOverride: false, draft: false },
    { ...second, status: "picture_ready", directionOverride: false, draft: false },
  ]);
  expect(kept).toEqual([]);
});

test("a passing edit clears the block and the override without swapping left and right", () => {
  const passing = shot({
    id: "shot-1",
    number: 1,
    status: "blocked",
    blockReason: sameWayReason,
    performers: [performer(ada, "Ada", "left", "Ben"), performer(ben, "Ben", "right", "Ada")],
  });
  expect(
    eyelineWrites([{ ...passing, directionOverride: true, draft: false }]),
  ).toEqual([
    {
      shotId: "shot-1",
      status: "draft",
      blockReason: null,
      directionOverride: false,
    },
  ]);

  const kept = applyDirectionOverride([
    { assetId: ada, name: "Ada", screenDirection: "left" as const, lookTarget: "Ben" },
  ]);
  expect(kept.directionOverride).toBe(true);
  expect(kept.performers[0]?.screenDirection).toBe("left");
  expect(kept.performers[0]?.screenDirection).not.toBe("right");
});

test("enqueue of a blocked shot inserts no video job, and an override does not skip the draft check", async () => {
  const insert = vi.fn(async () => undefined);
  const refused = await enqueue(
    {
      organizationId: "org-1",
      stage: "video",
      shotId: "shot-1",
      status: "blocked",
      blockReason: sameWayReason,
      directionOverride: false,
    },
    { insert },
  );
  expect(refused).toEqual({ ok: false, message: sameWayReason });
  expect(insert).not.toHaveBeenCalled();

  const motion = await enqueue(
    {
      organizationId: "org-1",
      stage: "motion",
      shotId: "shot-1",
      status: "blocked",
      blockReason: splitReverseReason,
      directionOverride: false,
    },
    { insert },
  );
  expect(motion).toEqual({ ok: false, message: splitReverseReason });
  expect(insert).not.toHaveBeenCalled();

  const drafted = await enqueue(
    {
      organizationId: "org-1",
      stage: "video",
      shotId: "shot-1",
      draft: true,
      status: "blocked",
      blockReason: sameWayReason,
      directionOverride: true,
    },
    { insert },
  );
  expect(drafted).toEqual({ ok: false, message: "The shot is still a draft." });
  expect(insert).not.toHaveBeenCalled();

  const overridden = await enqueue(
    {
      organizationId: "org-1",
      stage: "video",
      shotId: "shot-1",
      status: "blocked",
      blockReason: sameWayReason,
      directionOverride: true,
    },
    { insert },
  );
  expect(overridden.ok).toBe(false);
  expect(insert).not.toHaveBeenCalled();

  const approved = await enqueue(
    {
      organizationId: "org-1",
      stage: "video",
      shotId: "shot-1",
      status: "still_approved",
      blockReason: null,
      directionOverride: true,
    },
    { insert },
  );
  expect(approved).toEqual({ ok: true });
  expect(insert).toHaveBeenCalledTimes(1);

  const source = readFileSync("src/lib/jobs/enqueue.ts", "utf8");
  expect(source).not.toContain("grokVideo");
  expect(source).not.toContain("ledger_hold");
});

test("the blocked row shows the reason, the direction link, and an override that does not mirror", () => {
  const blocked: ProductionShot = {
    id: "shot-2",
    number: 2,
    description: "Sub-shot 1. Ada looks left.\nSub-shot 2. Ben looks left.",
    atmosphere: "Quiet.",
    shotType: "medium",
    cameraAngle: "eye level",
    cameraMovement: "hold",
    durationMs: 8000,
    videoPrompt: null,
    spokenLines: [],
    references: [],
    blockReason: sameWayReason,
    directionOverride: false,
    performers: [
      { assetId: ada, name: "Ada", screenDirection: "left", lookTarget: "Ben" },
      { assetId: ben, name: "Ben", screenDirection: "left", lookTarget: "Ada" },
    ],
  };
  const html = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "episode-1",
      shots: [blocked],
      selectedShotId: blocked.id,
    }),
  );
  expect(html).toContain(sameWayReason);
  expect(html).toContain("Fix direction");
  expect(html).toContain('href="/episodes/episode-1/shots?shot=shot-2#direction"');
  expect(html).toContain('id="direction"');
  expect(html).toContain("Override direction");
  expect(html).not.toContain("Direction override");

  const overridden = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "episode-1",
      shots: [{ ...blocked, directionOverride: true }],
      selectedShotId: blocked.id,
    }),
  );
  expect(overridden).toContain("Direction override");
  expect(overridden).toContain(sameWayReason);

  const surface = readFileSync("src/components/shots/VideoProduction.tsx", "utf8");
  const override = readFileSync("src/lib/shots/override-direction.ts", "utf8");
  const apply = readFileSync("src/lib/shots/apply-eyeline.ts", "utf8");
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/shots/page.tsx", "utf8");
  const route = readFileSync("src/app/api/shots/[shotId]/direction/route.ts", "utf8");
  for (const source of [surface, override, html, overridden]) {
    expect(source.toLowerCase()).not.toContain("mirror");
    expect(source).not.toContain(">Flip<");
  }
  expect(surface).not.toContain("scale-x-");
  expect(override).toContain("direction_override: true");
  expect(override).not.toContain("screen_direction");
  expect(override).not.toContain("screenDirection");
  const update = apply.slice(apply.indexOf(".update("), apply.indexOf(".eq("));
  expect(update).toContain("block_reason");
  expect(update).toContain("direction_override");
  expect(update).not.toContain("screen");
  expect(page.indexOf("await applyEpisodeEyeline")).toBeGreaterThan(page.indexOf("storeProposedDirection"));
  expect(route).toContain("applyEpisodeEyeline");
});

test("saving direction for a bad pair asks to block both shots and does not write a facing change", async () => {
  const persisted: { status: string; blockReason: string | null; directionOverride: boolean }[] = [];
  const rows = {
    shots: [
      {
        id: "shot-1",
        number: 1,
        description: "Sub-shot 1. Ada faces Ben.",
        status: "draft",
        block_reason: null,
        direction_override: false,
        scene_asset_id: "scene-1",
      },
      {
        id: "shot-2",
        number: 2,
        description: "Sub-shot 1. Ben faces Ada.",
        status: "draft",
        block_reason: null,
        direction_override: false,
        scene_asset_id: "scene-1",
      },
    ],
    shot_performers: [
      { shot_id: "shot-1", asset_id: ada, screen_direction: "left", look_target: "Ben" },
      { shot_id: "shot-1", asset_id: ben, screen_direction: "left", look_target: "Ada" },
      { shot_id: "shot-2", asset_id: ada, screen_direction: "left", look_target: "Ben" },
      { shot_id: "shot-2", asset_id: ben, screen_direction: "left", look_target: "Ada" },
    ],
    assets: [
      { id: ada, name: "Ada", kind: "character", sheet_approved_at: "2026-12-01T00:00:00.000Z" },
      { id: ben, name: "Ben", kind: "character", sheet_approved_at: "2026-12-01T00:00:00.000Z" },
      { id: "scene-1", name: "Room", kind: "scene", sheet_approved_at: null },
    ],
    asset_files: [{ asset_id: "scene-1" }],
  };
  const supabase = {
    from(table: keyof typeof rows) {
      const query = {
        eq() {
          return query;
        },
        in() {
          return query;
        },
        then(resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) {
          return Promise.resolve({ data: rows[table], error: null }).then(resolve, reject);
        },
      };
      return {
        select() {
          return query;
        },
      };
    },
  };

  const writes = await applyEpisodeEyeline(
    supabase as never,
    "org-1",
    "episode-1",
    async (_organizationId, next) => {
      persisted.push(...next);
    },
  );
  expect(writes.map((write) => write.shotId)).toEqual(["shot-1", "shot-2"]);
  expect(writes.every((write) => write.status === "blocked" && write.blockReason === sameWayReason)).toBe(true);
  expect(persisted).toEqual(writes);
  expect(JSON.stringify(persisted)).not.toContain("screenDirection");
});
