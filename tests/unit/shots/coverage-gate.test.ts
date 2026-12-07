import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import { enqueue } from "../../../src/lib/jobs/enqueue";
import { parseShotFieldBody } from "../../../src/lib/jobs/storyboard-http";
import {
  coverageBlock,
  coverageWrites,
  openOnTheRoom,
  repeatsPreviousAngle,
  type CoverageSegment,
} from "../../../src/lib/shots/coverage";
import type { ProductionShot } from "../../../src/lib/shots/production";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

function segment(
  id: string,
  number: number,
  sceneAssetId: string,
  shotType: string,
  cameraAngle: string,
): CoverageSegment {
  return { id, number, sceneAssetId, shotType, cameraAngle };
}

test("a close-up opening is blocked, and a wide opening followed by a close-up passes", () => {
  const opening = coverageBlock([segment("shot-1", 1, "scene-a", "close-up", "eye level")]);
  expect(opening.map((item) => item.reason)).toEqual([openOnTheRoom]);
  expect(openOnTheRoom).toBe("Open on the room.");
  expect(coverageBlock([segment("close-up-words", 1, "scene-a", "close up", "eye level")])[0]?.reason).toBe(
    openOnTheRoom,
  );
  expect(coverageBlock([segment("close-word", 1, "scene-a", "Close", "eye level")])[0]?.reason).toBe(openOnTheRoom);
  expect(coverageBlock([segment("medium", 1, "scene-a", "medium", "eye level")])[0]?.reason).toBe(null);

  const passing = coverageBlock([
    segment("shot-1", 1, "scene-a", "wide", "eye level"),
    segment("shot-2", 2, "scene-a", "close-up", "eye level"),
  ]);
  expect(passing.map((item) => item.reason)).toEqual([null, null]);
});

test("the same angle in one scene repeats, and the same angle in two scenes does not", () => {
  const repeated = coverageBlock([
    segment("shot-1", 1, "scene-a", "medium", "eye level"),
    segment("shot-2", 2, "scene-a", "medium", "eye level"),
  ]);
  expect(repeated.map((item) => item.reason)).toEqual([repeatsPreviousAngle, repeatsPreviousAngle]);
  expect(repeatsPreviousAngle).toBe("This repeats the previous angle.");

  const otherAngle = coverageBlock([
    segment("shot-1", 1, "scene-a", "medium", "eye level"),
    segment("shot-2", 2, "scene-a", "medium", "low"),
  ]);
  expect(otherAngle.map((item) => item.reason)).toEqual([null, null]);

  const twoScenes = coverageBlock([
    segment("shot-1", 1, "scene-a", "medium", "eye level"),
    segment("shot-2", 2, "scene-b", "medium", "eye level"),
  ]);
  expect(twoScenes.map((item) => item.reason)).toEqual([null, null]);
});

test("a passing edit clears the coverage override and does not rewrite the shot type", () => {
  expect(
    coverageWrites([
      {
        id: "shot-1",
        number: 1,
        sceneAssetId: "scene-a",
        shotType: "wide",
        cameraAngle: "eye level",
        status: "blocked",
        blockReason: openOnTheRoom,
        coverageOverride: true,
        draft: false,
      },
    ]),
  ).toEqual([
    {
      shotId: "shot-1",
      status: "draft",
      blockReason: null,
      coverageOverride: false,
    },
  ]);

  const override = readFileSync("src/lib/shots/override-coverage.ts", "utf8");
  const apply = readFileSync("src/lib/shots/apply-coverage.ts", "utf8");
  const update = apply.slice(apply.indexOf(".update("), apply.indexOf(".eq("));
  expect(override).toContain("coverage_override: true");
  expect(override).not.toContain("shot_type");
  expect(override).not.toContain("direction_override");
  expect(update).toContain("coverage_override");
  expect(update).toContain("block_reason");
  expect(update).not.toContain("direction_override");
  expect(update).not.toContain("shot_type");
  expect(update).not.toContain("performer");
});

test("enqueue of a blocked open or a repeated angle inserts no video job", async () => {
  const closeOpen = [segment("shot-1", 1, "scene-a", "close-up", "eye level")];
  const repeated = [
    segment("shot-1", 1, "scene-a", "medium", "eye level"),
    segment("shot-2", 2, "scene-a", "medium", "eye level"),
  ];
  const passing = [
    segment("shot-1", 1, "scene-a", "wide", "eye level"),
    segment("shot-2", 2, "scene-a", "close-up", "eye level"),
  ];
  const insert = vi.fn(async () => undefined);

  const opened = await enqueue(
    {
      organizationId: "org-1",
      stage: "video",
      shotId: "shot-1",
      coverageShots: closeOpen,
      coverageOverride: false,
    },
    { insert },
  );
  expect(opened).toEqual({ ok: false, message: openOnTheRoom });

  const motion = await enqueue(
    {
      organizationId: "org-1",
      stage: "motion",
      shotId: "shot-1",
      coverageShots: closeOpen,
      coverageOverride: false,
    },
    { insert },
  );
  expect(motion).toEqual({ ok: false, message: openOnTheRoom });

  const repeat = await enqueue(
    {
      organizationId: "org-1",
      stage: "video",
      shotId: "shot-2",
      coverageShots: repeated,
      coverageOverride: false,
    },
    { insert },
  );
  expect(repeat).toEqual({ ok: false, message: repeatsPreviousAngle });
  expect(insert).not.toHaveBeenCalled();

  expect(coverageBlock(passing).map((item) => item.reason)).toEqual([null, null]);
  const passed = await enqueue({
    organizationId: "org-1",
    stage: "video",
    shotId: "shot-1",
    status: "still_approved",
    coverageShots: passing,
    coverageOverride: false,
  });
  expect(passed).toEqual({ ok: true });
  expect(insert).not.toHaveBeenCalled();

  const source = readFileSync("src/lib/jobs/enqueue.ts", "utf8");
  expect(source).toContain("coverageBlock");
  expect(source).not.toContain("grokVideo");
  expect(source).not.toContain("ledger_hold");
});

test("shot type and camera angle save as one field, and the row links the open to both anchors", () => {
  expect(parseShotFieldBody({ shotType: "wide" })).toEqual({
    ok: true,
    body: { field: "shot_type", shotType: "wide" },
  });
  expect(parseShotFieldBody({ cameraAngle: "low" })).toEqual({
    ok: true,
    body: { field: "camera_angle", cameraAngle: "low" },
  });
  expect(parseShotFieldBody({ shotType: "wide", description: "The room." }).ok).toBe(false);
  expect(parseShotFieldBody({ cameraAngle: "low", shotType: "wide" }).ok).toBe(false);

  const blocked: ProductionShot = {
    id: "shot-1",
    number: 1,
    description: "Sub-shot 1. Ada fills the frame.",
    atmosphere: "Quiet.",
    shotType: "close-up",
    cameraAngle: "eye level",
    cameraMovement: "hold",
    durationMs: 8000,
    videoPrompt: null,
    spokenLines: [],
    references: [],
    blockReason: openOnTheRoom,
    directionOverride: false,
    coverageOverride: false,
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
  expect(html).toContain(openOnTheRoom);
  expect(html).toContain("Fix the open");
  expect(html).toContain('href="/episodes/episode-1/shots?shot=shot-1#description"');
  expect(html).toContain('href="/episodes/episode-1/shots?shot=shot-1#shot-type"');
  expect(html).toContain('id="description"');
  expect(html).toContain('id="shot-type"');
  expect(html).toContain("Override coverage");
  expect(html).not.toContain("Coverage override");

  const overridden = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "episode-1",
      shots: [{ ...blocked, coverageOverride: true }],
      selectedShotId: blocked.id,
    }),
  );
  expect(overridden).toContain("Coverage override");
  expect(overridden).toContain(openOnTheRoom);
  expect(overridden).not.toContain("Override coverage");

  const route = readFileSync("src/app/api/shots/[shotId]/route.ts", "utf8");
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/shots/page.tsx", "utf8");
  expect(route).toContain("shot_type: field.shotType");
  expect(route).toContain("camera_angle: field.cameraAngle");
  expect(route).toContain("applyEpisodeCoverage");
  expect(route).not.toContain("shot_performers");
  expect(route).not.toContain("direction_override");
  expect(page.indexOf("await applyEpisodeCoverage")).toBeGreaterThan(page.indexOf("storeProposedDirection"));
  expect(page.indexOf("await applyEpisodeCoverage")).toBeGreaterThan(page.indexOf("await applyEpisodeEyeline"));
});
