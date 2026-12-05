import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { AssetProduction } from "../../../src/components/assets/AssetProduction";
import {
  bindExtraction,
  parseExtractBlocks,
  unbindEpisodeAsset,
} from "../../../src/lib/assets/extract-bind";
import { extractPrompt } from "../../../src/lib/assets/extract-prompt";
import {
  libraryNameBlock,
  projectNearNameMessage,
} from "../../../src/lib/assets/library-edit";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

vi.mock("../../../src/app/(studio)/episodes/[episodeId]/assets/library-actions", () => ({
  saveLibraryAsset: async () => ({ error: null }),
  saveAssetPrompt: async () => ({ error: null }),
  keepEpisodeAsset: async () => ({ error: null }),
  removeEpisodeAsset: async () => ({ error: null }),
}));

vi.mock("../../../src/app/(studio)/episodes/[episodeId]/assets/sheet-actions", () => ({
  uploadCharacterImage: async () => ({ error: null }),
  approveCharacterSheet: async () => ({ error: null }),
  uploadAssetStill: async () => ({ error: null }),
  approveAssetStill: async () => ({ error: null }),
}));

vi.mock("../../../src/app/(studio)/(chrome)/projects/trash-actions", () => ({
  trashAssets: async () => ({ error: null }),
  restoreAssets: async () => ({ error: null }),
  deleteTrashedAssets: async () => ({ error: null }),
  emptyAssetTrash: async () => ({ error: null }),
}));

function characterBlock(name: string): string {
  return ["Character: " + name, "Role: protagonist", "Appearance: A calm face.", "Styling: A grey coat."].join("\n");
}

function sceneBlock(location: string, time: string): string {
  return [
    `Scene: ${location}`,
    `Time: ${time}`,
    "Description: An empty stone room.",
    "Lighting: Low sun.",
    "Place: Lagos",
    "Light: hard noon",
    "Ground: red dust",
    "Movement: people walk",
    "Distinguish: the lagoon stays",
    "Site: Ada's home",
    "Kind: home",
    "Materials: white walls",
    "Condition: kept",
    "Side: interior",
  ].join("\n");
}

test("a case-folded name updates the project row and a different name inserts", () => {
  const ada = bindExtraction(
    "character",
    parseExtractBlocks("character", characterBlock("ada")),
    [{ id: "ada-id", kind: "character", name: "Ada", facts: {} }],
    [],
  );
  expect(ada.writes).toEqual([
    expect.objectContaining({ action: "update", assetId: "ada-id", name: "ada" }),
  ]);

  const alias = bindExtraction(
    "character",
    parseExtractBlocks("character", characterBlock("Lin Xiaoyu (protagonist)")),
    [{ id: "lin-id", kind: "character", name: "Lin Xiaoyu", facts: {} }],
    [],
  );
  expect(alias.writes[0]).toMatchObject({ action: "update", assetId: "lin-id" });

  const spaced = bindExtraction(
    "character",
    parseExtractBlocks("character", characterBlock("Ada   Bo")),
    [{ id: "bo-id", kind: "character", name: "Ada Bo", facts: {} }],
    [],
  );
  expect(spaced.writes[0]).toMatchObject({ action: "update", assetId: "bo-id" });

  const other = bindExtraction(
    "character",
    parseExtractBlocks("character", characterBlock("adda")),
    [{ id: "ada-id", kind: "character", name: "Ada", facts: {} }],
    [],
  );
  expect(other.writes[0]).toMatchObject({ action: "insert", assetId: null, name: "adda" });

  const trashed = bindExtraction(
    "character",
    parseExtractBlocks("character", characterBlock("ada")),
    [{ id: "ada-id", kind: "character", name: "Ada", facts: {}, trashedAt: "2026-12-05T00:00:00Z" }],
    [],
  );
  expect(trashed.writes[0]).toMatchObject({ action: "insert", assetId: null });

  const scene = bindExtraction(
    "scene",
    parseExtractBlocks("scene", sceneBlock("room", "dusk")),
    [
      {
        id: "room-id",
        kind: "scene",
        name: "Room · Dusk",
        facts: { location: "Room", time: "Dusk" },
      },
    ],
    [],
  );
  expect(scene.writes[0]).toMatchObject({ action: "update", assetId: "room-id", name: "Room · Dusk" });
});

test("unbind drops the episode link and keeps the project asset", () => {
  const removed = unbindEpisodeAsset({ episodeId: "episode-2", assetId: "ada-id" });
  expect(removed.removedEpisodeId).toBe("episode-2");
  expect(removed.keptAssetId).toBe("ada-id");
  expect(libraryNameBlock("character", "ada", [{ id: "ada-id", kind: "character", name: "Ada", trashedAt: null, deletedAt: null }], null)).toBe(
    projectNearNameMessage,
  );
  expect(projectNearNameMessage).toBe("That name is already in the project.");
});

test("the episode lists the unbound cast and can remove a linked card", () => {
  const html = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "project-1",
      episodeId: "episode-2",
      assets: [
        {
          id: "lin-id",
          kind: "character",
          name: "Lin Xiaoyu",
          facts: { role: "protagonist", appearance: "A calm face.", styling: "A grey coat." },
          prompt: "Ink wash.",
        },
      ],
      cast: [
        {
          id: "ada-id",
          kind: "character",
          name: "Ada",
          facts: {},
          prompt: "",
        },
      ],
    }),
  );
  expect(html).toContain("Project cast");
  expect(html).toContain(">Ada<");
  expect(html).toContain(">Keep<");
  expect(html).toContain("Remove from episode");
  expect(html).not.toContain("ledger_hold");
});

test("the extract prompt keeps the stored name and Keep does not call xAI", () => {
  const prompt = extractPrompt("character", "Ada walks in.", ["Ada"], []);
  expect(prompt).toContain("Already in this project:\nAda");
  expect(prompt).not.toContain("ada");

  const action = readFileSync("src/app/(studio)/episodes/[episodeId]/assets/library-actions.ts", "utf8");
  const binder = readFileSync("src/lib/assets/extract-bind.ts", "utf8");
  expect(action).toContain("keep_episode_asset");
  expect(action).toContain("unbind_episode_asset");
  expect(action).not.toContain("ledger_hold");
  expect(action).not.toContain("api.x.ai");
  expect(action).not.toContain("grokImage");
  expect(binder).toContain("nearNameKey");
  expect(binder).not.toContain("ledger_hold");
  const sql = readFileSync("supabase/migrations/20261205120000_asset_near_name.sql", "utf8");
  expect(sql).toContain("folded_asset_name");
  expect(sql).toContain("delete from public.episode_assets");
  expect(sql).not.toContain("ledger_hold");
  expect(sql).not.toContain("api.x.ai");
});
