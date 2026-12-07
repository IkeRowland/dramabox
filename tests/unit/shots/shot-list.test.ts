import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import { enqueue } from "../../../src/lib/jobs/enqueue";
import { shotIsDraft } from "../../../src/lib/shots/coverage";
import {
  latestClipStatus,
  referenceCount,
  referenceCountLabel,
  shotsForVideoFilter,
  type ProductionShot,
} from "../../../src/lib/shots/production";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

function shot(partial: Pick<ProductionShot, "id" | "number"> & Partial<ProductionShot>): ProductionShot {
  return {
    description: "Sub-shot 1. Ada waits by the door.",
    atmosphere: "Still.",
    shotType: "medium",
    cameraAngle: "eye level",
    cameraMovement: "hold",
    durationMs: 8000,
    videoPrompt: null,
    spokenLines: [],
    references: [],
    ...partial,
  };
}

test("two characters and one scene count as 3 references when all three ids are set", () => {
  const count = referenceCount({
    characterIds: ["ada", "tunde"],
    sceneAssetId: "office",
    propIds: [],
  });
  expect(count).toBe(3);
  expect(
    referenceCount({
      characterIds: ["ada"],
      sceneAssetId: null,
      propIds: ["letter"],
    }),
  ).toBe(2);
  expect(referenceCountLabel(count)).toBe("3 references");

  const html = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [
        shot({
          id: "shot-1",
          number: 1,
          referenceCount: count,
          references: [
            { id: "ada", name: "Ada" },
            { id: "tunde", name: "Tunde" },
            { id: "office", name: "Office" },
          ],
        }),
      ],
    }),
  );

  expect(html).toContain("Shot 01");
  expect(html).toContain("Ada waits by the door.");
  expect(html).toContain("8s");
  expect(html).toContain("3 references");
  expect(html).toContain("Draft");
  expect(html).toContain("Blocked");
  expect(html).toContain('href="/episodes/ep/assets"');
  expect(html).not.toContain("<img");
  expect(html).not.toContain(">Ready<");
});

test("a character with no approved sheet keeps the shot a draft and video enqueue inserts nothing", async () => {
  expect(shotIsDraft({ sheetApprovedAt: [null], sceneHasApprovedStill: true })).toBe(true);
  expect(
    shotIsDraft({
      sheetApprovedAt: ["2026-12-01T00:00:00.000Z"],
      sceneHasApprovedStill: false,
    }),
  ).toBe(true);
  expect(
    shotIsDraft({
      sheetApprovedAt: ["2026-12-01T00:00:00.000Z"],
      sceneHasApprovedStill: true,
    }),
  ).toBe(false);

  const insert = vi.fn(async () => undefined);
  const refused = await enqueue(
    { organizationId: "org-1", stage: "video", shotId: "shot-1", draft: true },
    { insert },
  );
  expect(refused).toEqual({ ok: false, message: "The shot is still a draft." });
  expect(insert).not.toHaveBeenCalled();

  const motion = await enqueue(
    { organizationId: "org-1", stage: "motion", shotId: "shot-1", draft: true },
    { insert },
  );
  expect(motion).toEqual({ ok: false, message: "The shot is still a draft." });
  expect(insert).not.toHaveBeenCalled();

  const source = readFileSync("src/lib/jobs/enqueue.ts", "utf8");
  const coverage = readFileSync("src/lib/shots/coverage.ts", "utf8");
  expect(source).not.toContain("grokVideo");
  expect(coverage).not.toContain("fetch(");
  expect(coverage).not.toContain("supabase");
});

test("missing video includes a shot with no video file and failed includes only a failed video job", () => {
  const open = shot({ id: "open", number: 1, hasVideoFile: false, latestClipStatus: latestClipStatus([]) });
  const failed = shot({
    id: "failed",
    number: 2,
    hasVideoFile: false,
    latestClipStatus: latestClipStatus([
      { stage: "storyboard", status: "failed", createdAt: "2026-12-06T00:00:00.000Z" },
      { stage: "video", status: "failed", createdAt: "2026-12-06T01:00:00.000Z" },
    ]),
  });
  const filed = shot({
    id: "filed",
    number: 3,
    hasVideoFile: true,
    latestClipStatus: latestClipStatus([
      { stage: "motion", status: "failed", createdAt: "2026-12-05T00:00:00.000Z" },
      { stage: "video", status: "succeeded", createdAt: "2026-12-06T02:00:00.000Z" },
    ]),
  });
  const shots = [filed, open, failed];

  expect(shotsForVideoFilter(shots, "missing-video").map((item) => item.id)).toEqual(["open", "failed"]);
  expect(shotsForVideoFilter(shots, "failed").map((item) => item.id)).toEqual(["failed"]);
  expect(shotsForVideoFilter(shots, "all").map((item) => item.id)).toEqual(["filed", "open", "failed"]);

  const missing = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      initialFilter: "missing-video",
      shots,
    }),
  );
  expect(missing).toContain("All 3");
  expect(missing).toContain("Missing video 2");
  expect(missing).toContain("Failed 1");
  expect(missing).toContain('data-shot-filter="missing-video"');
  expect(missing).toContain('aria-pressed="true"');
  expect(missing).toContain('data-shot-row="open"');
  expect(missing).toContain('data-shot-row="failed"');
  expect(missing).not.toContain('data-shot-row="filed"');

  const failedOnly = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      initialFilter: "failed",
      shots,
    }),
  );
  expect(failedOnly).toContain('data-shot-row="failed"');
  expect(failedOnly).not.toContain('data-shot-row="open"');
  expect(failedOnly).not.toContain('data-shot-row="filed"');
  expect(failedOnly).toContain("Generating 0");
  expect(failedOnly).toContain("Done 1");
  expect(failedOnly).toContain("Failed 1");
  expect(failedOnly).toContain("Batch prompts");
  expect(failedOnly).toContain("Select");
  expect(failedOnly).toContain("Batch videos");
  expect(failedOnly).toContain("Generate");
  expect(failedOnly).toContain("disabled");
});

test("duration saves immediately and description still waits", () => {
  const editor = readFileSync("src/components/shots/ShotEditor.tsx", "utf8");
  const effects = editor.split("useEffect(").slice(1);
  const delayed = effects.find((block) => block.includes("rawAutosaveDelayMs"));
  const immediate = effects.find((block) => block.includes("durationSeconds"));
  expect(delayed).toBeTruthy();
  expect(immediate).toBeTruthy();
  expect(delayed).toContain("saveText()");
  expect(delayed).not.toContain("durationSeconds");
  expect(immediate).not.toContain("rawAutosaveDelayMs");
  expect(immediate).toContain("durationSeconds");
  expect(immediate).toContain('method: "PUT"');
});
