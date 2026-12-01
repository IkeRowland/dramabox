import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { AssetProduction } from "../../../src/components/assets/AssetProduction";
import { stageBlocks } from "../../../src/components/studio/stage-blocks";
import {
  addAssetLabel,
  assetActionDisabledSuffix,
  assetGroups,
  assetTitle,
  assetToolbar,
  cardActionDisabledSuffix,
  emptyField,
  generateAssetLabel,
  readyTotalLabel,
  uploadAssetLabel,
} from "../../../src/lib/assets/production";

test("asset production copy matches the empty studio", () => {
  expect(assetTitle).toBe("Asset production");
  expect(readyTotalLabel).toBe("0/0 ready");
  expect(assetToolbar.map((action) => action.label)).toEqual([
    "Re-extract characters",
    "Re-extract scenes",
    "Re-extract props",
    "Batch characters",
    "Batch scenes",
    "Batch props",
  ]);
  expect(assetToolbar.filter((action) => action.accent).map((action) => action.label)).toEqual([
    "Batch characters",
    "Batch scenes",
    "Batch props",
  ]);
  expect(assetGroups.map((group) => group.label)).toEqual(["Characters", "Scenes", "Props"]);
});

test("empty asset production keeps the toolbar, three dashed cards, and the link back", () => {
  const html = renderToStaticMarkup(
    createElement(
      AssetProduction,
      null,
      createElement("a", { href: "/episodes/ep/script" }, stageBlocks.assets.linkLabel),
    ),
  );

  expect(html).toContain(assetTitle);
  expect(html).toContain(readyTotalLabel);
  expect(html).toContain(stageBlocks.assets.linkLabel);
  expect(html).toContain('href="/episodes/ep/script"');
  expect(html).toContain('data-empty-card="characters"');
  expect(html).toContain('data-empty-card="scenes"');
  expect(html).toContain('data-empty-card="props"');
  expect(html).toContain("grid-cols-4");
  expect(html).toContain("border-dashed");
  for (const action of assetToolbar) {
    expect(html).toContain(action.label);
    expect(html).toContain(assetActionDisabledSuffix);
  }
  expect(html).toContain(addAssetLabel);
  expect(html).toContain(generateAssetLabel);
  expect(html).toContain(uploadAssetLabel);
  expect(html).toContain(cardActionDisabledSuffix);
  expect(html).toContain(emptyField);
  expect(html).toContain("disabled");
  expect(html).not.toContain("huobao");
  expect(html).not.toContain("Shot 01");
});

test("asset routes paint the groups and do not start extraction", () => {
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/assets/page.tsx", "utf8");
  const surface = readFileSync("src/components/assets/AssetProduction.tsx", "utf8");
  const copy = readFileSync("src/lib/assets/production.ts", "utf8");

  expect(page).toContain("AssetProduction");
  expect(page).toContain("BlockedRow");
  expect(page).toContain("isStageBlocked");
  expect(page).toContain("StudioShell");
  expect(page).toContain('stagePath="/assets"');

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
