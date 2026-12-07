import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));

import { markDoneDisabledReason, MergeExport } from "../../../src/components/merge/MergeExport";
import { episodeReadyToFinish, type DoneShot } from "../../../src/lib/shots/done";
import { stageBlocks } from "../../../src/components/studio/stage-blocks";
import {
  clearSelectionLabel,
  filmEmptyCopy,
  filmsTitle,
  markDoneLabel,
  mergeActionDisabledSuffix,
  mergeSelectedLabel,
  refreshLabel,
  shotsReadyLabel,
  shotsTitle,
} from "../../../src/lib/merge/surface";

test("merge copy matches the empty export surface", () => {
  expect(filmsTitle).toBe("Films");
  expect(filmEmptyCopy).toBe("No film yet. Select generated shots below, then merge.");
  expect(shotsTitle).toBe("Shots");
  expect(shotsReadyLabel).toBe("0/0");
  expect(mergeSelectedLabel(0)).toBe("Merge selected (0)");
  expect(mergeSelectedLabel(-2)).toBe("Merge selected (0)");
  expect(markDoneLabel).toBe("Mark done");
  expect(clearSelectionLabel).toBe("Clear selection");
  expect(refreshLabel).toBe("Refresh");
});

test("empty merge keeps the film well, the shot grid, and a disabled merge", () => {
  const html = renderToStaticMarkup(
    createElement(
      MergeExport,
      null,
      createElement("a", { href: "/episodes/ep/shots" }, stageBlocks.merge.linkLabel),
    ),
  );

  expect(html).toContain(filmsTitle);
  expect(html).toContain(filmEmptyCopy);
  expect(html).toContain(shotsTitle);
  expect(html).toContain(shotsReadyLabel);
  expect(html).toContain(markDoneLabel);
  expect(html).toContain(refreshLabel);
  expect(html).toContain(clearSelectionLabel);
  expect(html).toContain("Merge selected (0)");
  expect(html).toContain(mergeActionDisabledSuffix);
  expect(html).toContain(stageBlocks.merge.linkLabel);
  expect(html).toContain('href="/episodes/ep/shots"');
  expect(html).toContain("grid-cols-5");
  expect(html).toContain('data-film-well');
  expect(html).toContain('data-shot-grid');
  expect(html).toContain("min-h-[88px]");
  expect(html).not.toContain("Shot 01");
  expect(html).not.toContain("huobao");

  const markDone = html.match(/<button[^>]*data-action="mark-done"[^>]*>/)?.[0] ?? "";
  const clear = html.match(/<button[^>]*data-action="clear-selection"[^>]*>/)?.[0] ?? "";
  const merge = html.match(/<button[^>]*data-action="merge-selected"[^>]*>/)?.[0] ?? "";
  expect(hasDisabledAttribute(markDone)).toBe(false);
  expect(html).not.toContain("Mark done stays closed until the film can be finished.");
  expect(hasDisabledAttribute(clear)).toBe(false);
  expect(hasDisabledAttribute(merge)).toBe(true);
});

test("mark done stays disabled when the episode is not ready to finish", () => {
  const shots: DoneShot[] = [
    {
      id: "shot-1",
      videoOutput: null,
      lines: [{ id: "line-1", delivery: "on_camera", speechOutput: null }],
    },
  ];
  expect(episodeReadyToFinish(shots)).toBe(false);
  const html = renderToStaticMarkup(createElement(MergeExport, { shots }));
  const markDone = html.match(/<button[^>]*data-action="mark-done"[^>]*>/)?.[0] ?? "";
  expect(hasDisabledAttribute(markDone)).toBe(true);
  expect(markDoneDisabledReason(shots)).toBe("Shot 00 has no clip.");
  expect(html).toContain(markDoneDisabledReason(shots));
  expect(html).toContain("Shot 00 has no clip.");
  expect(html).not.toContain("api.x.ai");
});

test("a finished episode offers undo until it is marked open again", () => {
  const shots: DoneShot[] = [
    {
      id: "shot-1",
      number: 1,
      videoOutput: "ready",
      lines: [{ id: "line-1", delivery: "on_camera", speechOutput: null }],
    },
  ];
  const doneHtml = renderToStaticMarkup(
    createElement(MergeExport, { shots, episodeStatus: "done", episodeId: "episode-1" }),
  );
  const openHtml = renderToStaticMarkup(
    createElement(MergeExport, { shots, episodeStatus: "locked", episodeId: "episode-1" }),
  );
  const doneButton = doneHtml.match(/<button[^>]*data-action="mark-done"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? "";
  const openButton = openHtml.match(/<button[^>]*data-action="mark-done"[^>]*>[\s\S]*?<\/button>/)?.[0] ?? "";
  expect(doneButton).toContain("Undo done");
  expect(hasDisabledAttribute(doneButton)).toBe(false);
  expect(openButton).toContain(markDoneLabel);
  expect(openButton).not.toContain("Undo done");
  expect(doneHtml).not.toContain("productions/");
});

function hasDisabledAttribute(tag: string): boolean {
  const withoutClass = tag.replace(/class="[^"]*"/g, "");
  return /\sdisabled(?:=|\s|>)/.test(withoutClass);
}

test("the merge page paints both regions and leaves the stitch on the job", () => {
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/merge/page.tsx", "utf8");
  const surface = readFileSync("src/components/merge/MergeExport.tsx", "utf8");
  const copy = readFileSync("src/lib/merge/surface.ts", "utf8");
  const reload = readFileSync("src/components/studio/ReloadEpisodeButton.tsx", "utf8");

  expect(page).toContain("MergeExport");
  expect(page).toContain("BlockedRow");
  expect(page).toContain("isStageBlocked");
  expect(page).toContain('stagePath="/merge"');
  expect(surface).toContain('variant="header"');
  expect(surface).toContain("selectEligibleLabel");
  expect(surface).toContain("mergeConfirmCopy");
  expect(surface).toContain('data-action="select-eligible"');
  expect(page).toContain("loadMergeBoard");
  expect(reload).toContain("router.refresh");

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
