import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));

import { MergeExport } from "../../../src/components/merge/MergeExport";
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
  expect(hasDisabledAttribute(clear)).toBe(false);
  expect(hasDisabledAttribute(merge)).toBe(true);
});

function hasDisabledAttribute(tag: string): boolean {
  const withoutClass = tag.replace(/class="[^"]*"/g, "");
  return /\sdisabled(?:=|\s|>)/.test(withoutClass);
}

test("the merge route paints both regions and does not run a merge", () => {
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/merge/page.tsx", "utf8");
  const surface = readFileSync("src/components/merge/MergeExport.tsx", "utf8");
  const copy = readFileSync("src/lib/merge/surface.ts", "utf8");
  const reload = readFileSync("src/components/studio/ReloadEpisodeButton.tsx", "utf8");

  expect(page).toContain("MergeExport");
  expect(page).toContain("BlockedRow");
  expect(page).toContain("isStageBlocked");
  expect(page).toContain('stagePath="/merge"');
  expect(surface).toContain('variant="header"');
  expect(surface).not.toContain("onClick={");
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
