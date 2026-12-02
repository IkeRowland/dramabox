import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import { stageBlocks } from "../../../src/components/studio/stage-blocks";
import {
  aspectRatioLabel,
  boundReferencesLabel,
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
} from "../../../src/lib/shots/production";

test("video production metrics stay at zero and keep the project aspect ratio", () => {
  expect(videoTitle).toBe("Video production");
  expect(aspectRatioLabel("16:9")).toBe("16:9");
  expect(aspectRatioLabel("9:16")).toBe("9:16");
  expect(aspectRatioLabel("4:3")).toBe(emptyField);
  expect(aspectRatioLabel(null)).toBe(emptyField);
  expect(videoStatsLine("16:9")).toBe("0 shots · 0s · 16:9");
  expect(videoFilters.map((filter) => filter.count)).toEqual([0, 0, 0]);
  expect(videoMetrics.map((metric) => metric.count)).toEqual([0, 0, 0]);
  expect(videoActions.map((action) => action.label)).toEqual([
    "Rebuild storyboard",
    "Batch prompts",
    "Select",
    "Batch videos",
  ]);
  expect(inspectorFooter("720p")).toBe("Not chosen · 720p");
  expect(inspectorFooter("  ")).toBe(`Not chosen · ${emptyField}`);
  expect(playerTimecode).toBe("0:00");
  expect(shotLengthHelp).toBe("4–15s");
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
  expect(html).toContain("Not chosen · 720p");
  expect(html).toMatch(/data-reference-tray[^>]*><\/div>/);
  expect(html).toMatch(/data-bound-references[^>]*><\/div>/);
  for (const label of shotFields) expect(html).toContain(label);
  for (const action of videoActions) expect(html).toContain(action.label);
  expect(html).toContain(generateLabel);
  expect(html).toContain(videoActionDisabledSuffix);
  expect(html).toContain(emptyField);
  expect(html).toContain("disabled");
  expect(html).not.toContain("Shot 01");
  expect(html).not.toContain("huobao");
});

test("the video route paints one surface and does not start a render", () => {
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/shots/page.tsx", "utf8");
  const surface = readFileSync("src/components/shots/VideoProduction.tsx", "utf8");
  const copy = readFileSync("src/lib/shots/production.ts", "utf8");

  expect(page).toContain("VideoProduction");
  expect(page).toContain("BlockedRow");
  expect(page).toContain("isStageBlocked");
  expect(page).toContain("aspect_ratio");
  expect(page).toContain('stagePath="/shots"');
  expect(page).toContain("stageBlocks.storyboard");
  expect(page).not.toContain('from("shots")');
  expect(page).not.toContain('from("assets")');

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
