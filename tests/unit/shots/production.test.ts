import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import { stageBlocks } from "../../../src/components/studio/stage-blocks";
import { buildShotPrompt } from "../../../src/lib/prompts/build";
import {
  aspectRatioLabel,
  boundReferencesLabel,
  builtFromEarlierLock,
  earlierLockNotice,
  emptyField,
  generateLabel,
  inspectorFooter,
  playerTimecode,
  referenceTrayLabel,
  shotFields,
  shotLengthHelp,
  takesEmptyLabel,
  videoActionDisabledSuffix,
  videoActions,
  videoFilters,
  videoMetrics,
  videoPromptLabel,
  videoStatsLine,
  videoTitle,
  type ProductionShot,
} from "../../../src/lib/shots/production";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

test("video production metrics stay at zero and keep the project aspect ratio", () => {
  expect(videoTitle).toBe("Video production");
  expect(aspectRatioLabel("16:9")).toBe("16:9");
  expect(aspectRatioLabel("9:16")).toBe("9:16");
  expect(aspectRatioLabel("4:3")).toBe(emptyField);
  expect(aspectRatioLabel(null)).toBe(emptyField);
  expect(videoStatsLine(0, 0, "16:9")).toBe("0 shots · 0s · 16:9");
  expect(videoStatsLine(2, 24, "16:9")).toBe("2 shots · 24s · 16:9");
  expect(videoFilters([]).map((filter) => filter.count)).toEqual([0, 0, 0]);
  expect(videoMetrics([]).map((metric) => metric.count)).toEqual([0, 0, 0]);
  expect(videoActions.map((action) => action.label)).toEqual([
    "Rebuild storyboard",
    "Batch prompts",
    "Select",
    "Batch videos",
  ]);
  expect(inspectorFooter("720p")).toBe("Grok Imagine Video 1.5 · 720p");
  expect(inspectorFooter("  ")).toBe(`Grok Imagine Video 1.5 · ${emptyField}`);
  expect(playerTimecode).toBe("0:00");
  expect(shotLengthHelp).toBe("8–15s");
});

test("empty video production keeps three columns, em dashes, and a disabled generate", () => {
  const html = renderToStaticMarkup(
    createElement(
      VideoProduction,
      { aspectRatio: "16:9", resolution: "720p" },
      createElement("a", { href: "/episodes/ep/assets" }, stageBlocks.video.linkLabel),
    ),
  );

  expect(html).toContain(videoTitle);
  expect(html).toContain("0 shots · 0s · 16:9");
  expect(html).toContain("All 0");
  expect(html).toContain("Missing video 0");
  expect(html).toContain("Generating 0");
  expect(html).toContain("Done 0");
  expect(html).toContain(stageBlocks.video.linkLabel);
  expect(html).toContain('href="/episodes/ep/assets"');
  expect(html).toContain('data-empty-shot-row');
  expect(html).toContain("grid-cols-[300px_minmax(0,1fr)_320px]");
  expect(html).toContain("max-[1099px]:grid-cols-[300px_minmax(0,1fr)]");
  expect(html).toContain("max-[1099px]:col-start-2");
  expect(html).toContain("max-[1099px]:row-span-2");
  expect(html).toContain(playerTimecode);
  expect(html).toContain(shotLengthHelp);
  expect(html).toContain(takesEmptyLabel);
  expect(html).toContain(videoPromptLabel);
  expect(html).toContain(referenceTrayLabel);
  expect(html).toContain(boundReferencesLabel);
  expect(html).toContain("Grok Imagine Video 1.5 · 720p");
  expect(html).toMatch(/data-reference-tray[^>]*><\/div>/);
  expect(html).toMatch(/data-bound-references[^>]*><\/div>/);
  for (const label of shotFields) expect(html).toContain(label);
  for (const action of videoActions) expect(html).toContain(action.label);
  expect(html).toContain(generateLabel);
  expect(html).toContain(videoActionDisabledSuffix);
  expect(html).toContain(emptyField);
  expect(html).toContain("disabled");
  expect(html).not.toContain("Shot 01");
  expect(html).not.toContain("Add a bridge");
  expect(html).not.toContain("huobao");
});

test("a saved shot shows its picture, length, spoken line, and video prompt", () => {
  const scene = "Office \u00B7 Dusk";
  const description = "Sub-shot 1. Lin Xiaoyu stands by the door.\nSub-shot 2. The letter is on the table.";
  const prompt = buildShotPrompt(description, 12000, ["Lin Xiaoyu"], scene, ["Letter"]);
  const shot: ProductionShot = {
    id: "shot-1",
    number: 1,
    description,
    atmosphere: "The room is still.",
    shotType: "medium",
    cameraAngle: "eye level",
    cameraMovement: "hold",
    durationMs: 12000,
    videoPrompt: prompt,
    spokenLines: ['Lin Xiaoyu says: "We leave tonight."'],
    references: [{ id: "char-lin", name: "Lin Xiaoyu" }],
  };
  const html = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [shot],
      selectedShotId: shot.id,
    }),
  );

  const text = html.replaceAll("&quot;", '"').replaceAll("&amp;", "&");
  expect(text).toContain("Shot 01");
  expect(text).toContain("Lin Xiaoyu stands by the door.");
  expect(text).toContain("12s");
  expect(text).toContain("Draft");
  expect(text).toContain('Lin Xiaoyu says: "We leave tonight."');
  expect(text).toContain("0-3");
  expect(html).toContain(generateLabel);
  expect(html).toContain("disabled");
  expect(html).not.toContain("data-empty-shot-row");
  expect(html).not.toContain("Add a bridge");
  expect(html).not.toContain(earlierLockNotice);

  const earlier = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [{ ...shot, earlierLock: true }],
      selectedShotId: shot.id,
    }),
  );
  expect(earlier).toContain(earlierLockNotice);
  expect(builtFromEarlierLock("revision-a", "revision-b")).toBe(true);
  expect(builtFromEarlierLock("revision-a", "revision-a")).toBe(false);
  expect(builtFromEarlierLock(undefined, "revision-a")).toBe(false);
});

test("two cities offer a bridge and a bridge shot can be removed", () => {
  const base = {
    atmosphere: "Quiet.",
    shotType: "wide",
    cameraAngle: "eye level",
    cameraMovement: "hold",
    durationMs: 10000,
    videoPrompt: null,
    spokenLines: [] as string[],
    references: [] as ProductionShot["references"],
  };
  const lagos: ProductionShot = {
    ...base,
    id: "shot-lagos",
    number: 1,
    description: "Sub-shot 1. Traffic fills the road.\nSub-shot 2. The lights change.",
    placeName: "Lagos",
    coverage: "dialogue",
  };
  const sameCity: ProductionShot = {
    ...base,
    id: "shot-market",
    number: 2,
    description: "Sub-shot 1. Ada stands in the market.\nSub-shot 2. Ada looks down the road.",
    placeName: "Lagos",
    coverage: "dialogue",
  };
  const sameHtml = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [lagos, sameCity],
    }),
  );
  expect(sameHtml).not.toContain("Add a bridge");

  const abuja: ProductionShot = {
    ...base,
    id: "shot-abuja",
    number: 2,
    description: "Sub-shot 1. Ada stands at the gate.\nSub-shot 2. The gate stays shut.",
    placeName: "Abuja",
    coverage: "dialogue",
    videoPrompt: "Traffic fills the road. into The gate stays shut.",
  };
  const between = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [lagos, abuja],
      selectedShotId: abuja.id,
    }),
  );
  const betweenText = between.replaceAll("&quot;", '"');
  expect(betweenText).toContain("Add a bridge");
  expect(betweenText).toContain("Traffic fills the road. into The gate stays shut.");
  expect(betweenText).not.toContain("Kano");
  expect(between).not.toContain(">Delete<");

  const bridge: ProductionShot = {
    ...base,
    id: "shot-bridge",
    number: 2,
    description: "Lagos to Abuja",
    placeName: null,
    coverage: "bridge",
    durationMs: 9000,
  };
  const withBridge = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [lagos, bridge, { ...abuja, number: 3 }],
    }),
  );
  expect(withBridge).toContain(">Delete<");
  expect(withBridge).not.toContain("Add a bridge");
});

test("the video route paints one surface and does not start a render", () => {
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/shots/page.tsx", "utf8");
  const surface = readFileSync("src/components/shots/VideoProduction.tsx", "utf8");
  const copy = readFileSync("src/lib/shots/production.ts", "utf8");

  expect(page).toContain("VideoProduction");
  expect(page).toContain("BlockedRow");
  expect(page).toContain("aspect_ratio");
  expect(page).toContain('stagePath="/shots"');
  expect(page).toContain("stageBlocks.storyboard");
  expect(page).toContain('from("shots")');
  expect(page).toContain(
    "assets(id, project_id, organization_id, kind, name, deleted_at, place_id, speech_note, speech_sample)",
  );
  expect(page).toContain("buildTransitionPrompt");
  expect(surface).toContain("AddBridgeButton");
  expect(surface).toContain("DeleteBridgeButton");
  expect(page).not.toContain("isStageBlocked");
  expect(page).not.toContain("stageBlocks.video");

  for (const source of [page, surface, copy]) {
    expect(source).not.toContain("huobao");
    expect(source).not.toContain("muapi");
    expect(source).not.toContain("ffmpeg");
    expect(source).not.toContain("modal");
    expect(source).not.toContain(".insert(");
    expect(source).not.toContain(".update(");
    expect(source).not.toContain("enqueue");
  }
});
