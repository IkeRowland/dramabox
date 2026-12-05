import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { AssetProduction } from "../../../src/components/assets/AssetProduction";
import { AssetPurgeConfirm } from "../../../src/components/projects/AssetLibraryPanel";
import {
  activeNameMessage,
  libraryFieldMessage,
  libraryNameBlock,
  parseLibraryDraft,
  shownOnEpisode,
  trashedNameMessage,
  type HeldAssetName,
} from "../../../src/lib/assets/library-edit";
import { generateAssetLabel, readyTotalText, uploadAssetLabel } from "../../../src/lib/assets/production";
import { stageBlocks } from "../../../src/components/studio/stage-blocks";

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
}));

vi.mock("../../../src/app/(studio)/episodes/[episodeId]/assets/sheet-actions", () => ({
  uploadCharacterImage: async () => ({ error: null }),
  approveCharacterSheet: async () => ({ error: null }),
}));

vi.mock("../../../src/app/(studio)/(chrome)/projects/trash-actions", () => ({
  trashAssets: async () => ({ error: null }),
  restoreAssets: async () => ({ error: null }),
  deleteTrashedAssets: async () => ({ error: null }),
  emptyAssetTrash: async () => ({ error: null }),
}));

const ada: HeldAssetName = {
  id: "asset-ada",
  kind: "character",
  name: "Ada",
  trashedAt: null,
  deletedAt: null,
};

function buttons(html: string): string[] {
  return html.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
}

test("a hand-added prop named cup is accepted and a second Ada is refused", () => {
  const cup = parseLibraryDraft({
    kind: "prop",
    name: "cup",
    type: "object",
    description: "A small cup.",
    rank: "1",
  });
  expect(cup).toEqual({
    draft: {
      kind: "prop",
      name: "cup",
      facts: { type: "object", description: "A small cup.", rank: "1" },
    },
  });
  expect(cup).not.toHaveProperty("job");

  const alias = parseLibraryDraft({
    kind: "character",
    name: "Ada (lead)",
    role: "protagonist",
    appearance: "A calm face.",
    styling: "A grey coat.",
  });
  expect(alias).toEqual({
    draft: {
      kind: "character",
      name: "Ada",
      facts: { role: "protagonist", appearance: "A calm face.", styling: "A grey coat." },
    },
  });

  expect(libraryNameBlock("character", "Ada", [ada], null)).toBe(activeNameMessage);
  expect(
    libraryNameBlock("character", "Ada", [{ ...ada, trashedAt: "2026-01-01T00:00:00.000Z" }], null),
  ).toBe(trashedNameMessage);
  expect(trashedNameMessage).toBe("Restore that asset. A second row was not added.");
  expect(libraryNameBlock("character", "Ada", [{ ...ada, deletedAt: "2026-01-01T00:00:00.000Z" }], null)).toBe(
    null,
  );
  expect(libraryNameBlock("character", "Ada", [ada], ada.id)).toBe(null);
  expect(libraryNameBlock("prop", "Ada", [ada], null)).toBe(null);
  expect(libraryNameBlock("prop", "cup", [ada], null)).toBe(null);

  expect(
    parseLibraryDraft({
      kind: "prop",
      name: " ",
      type: "object",
      description: "A small cup.",
      rank: "1",
    }),
  ).toEqual({ error: libraryFieldMessage });
  expect(
    parseLibraryDraft({
      kind: "prop",
      name: "cup",
      type: "object",
      description: "A small cup.",
      rank: "1",
      extra: "no",
    }),
  ).toEqual({ error: libraryFieldMessage });
  expect(libraryFieldMessage).toBe("Check the text and try again.");

  const scene = parseLibraryDraft({
    kind: "scene",
    location: "Room",
    time: "Dusk",
    description: "An empty room.",
    lighting: "Low",
  });
  expect(scene).toEqual({
    draft: {
      kind: "scene",
      name: "Room \u00B7 Dusk",
      facts: { location: "Room", time: "Dusk", description: "An empty room.", lighting: "Low" },
    },
  });
});

test("a trashed asset is hidden from every episode and purge copy comes first", () => {
  expect(shownOnEpisode({ deletedAt: null, trashedAt: null })).toBe(true);
  expect(shownOnEpisode({ deletedAt: null, trashedAt: "2026-01-01T00:00:00.000Z" })).toBe(false);
  expect(shownOnEpisode({ deletedAt: "2026-01-01T00:00:00.000Z", trashedAt: null })).toBe(false);

  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/assets/page.tsx", "utf8");
  expect(page).toContain("trashed_at");
  expect(page).toContain("shownOnEpisode");
  expect(page).not.toContain(".insert(");
  expect(page).not.toContain(".update(");

  const confirm = renderToStaticMarkup(
    createElement(AssetPurgeConfirm, {
      pending: false,
      onDelete() {
        return undefined;
      },
      onCancel() {
        return undefined;
      },
    }),
  );
  expect(confirm.indexOf("This removes the asset.")).toBeGreaterThan(-1);
  expect(confirm.indexOf("This removes the asset.")).toBeLessThan(confirm.indexOf("Delete forever"));
  expect(confirm).toContain("Cancel");

  const menus = readFileSync("src/components/projects/TrashMenus.tsx", "utf8");
  const deleteBranch = menus.slice(menus.indexOf('confirm === "delete"'));
  expect(deleteBranch.indexOf("Delete selected forever? This cannot be undone.")).toBeLessThan(
    deleteBranch.indexOf("onDeleteSelected"),
  );
  const emptyBranch = menus.slice(menus.indexOf('confirm === "empty"'));
  expect(emptyBranch.indexOf("Empty trash? This cannot be undone.")).toBeLessThan(emptyBranch.indexOf("onEmpty"));

  const panel = readFileSync("src/components/projects/AssetLibraryPanel.tsx", "utf8");
  expect(panel.indexOf("This removes the asset.")).toBeLessThan(panel.indexOf("onClick={onDelete}"));
  expect(panel).toContain("onCancel={() => setArmed(false)}");
});

test("generate and upload stay disabled and the save path inserts no job", () => {
  const html = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "00000000-0000-4000-8000-000000000010",
      episodeId: "00000000-0000-4000-8000-000000000011",
      assets: [
        {
          id: "00000000-0000-4000-8000-000000000012",
          kind: "character",
          name: "Ada",
          facts: { role: "protagonist", appearance: "A calm face.", styling: "A grey coat." },
          prompt: "",
        },
        {
          id: "00000000-0000-4000-8000-000000000013",
          kind: "scene",
          name: "Room \u00B7 Dusk",
          facts: { location: "Room", time: "Dusk", description: "An empty room.", lighting: "Low" },
          prompt: "",
        },
        {
          id: "00000000-0000-4000-8000-000000000014",
          kind: "prop",
          name: "cup",
          facts: { type: "object", description: "A small cup.", rank: "1" },
          prompt: "",
        },
      ],
    }),
  );

  expect(html).toContain("Ada");
  expect(html).toContain("protagonist");
  expect(html).toContain("Room \u00B7 Dusk");
  expect(html).toContain("cup");
  expect(html).toContain(readyTotalText(3));
  expect(readyTotalText(3)).toBe("0/3 ready");
  const generates = buttons(html).filter((button) => button.includes(`>${generateAssetLabel}`));
  const uploads = buttons(html).filter((button) => button.includes(`>${uploadAssetLabel}`));
  expect(generates.length).toBeGreaterThan(0);
  expect(uploads.length).toBeGreaterThan(0);
  for (const button of generates) expect(button).toContain('aria-disabled="true"');
  expect(uploads.filter((button) => !button.includes('aria-disabled="true"'))).toHaveLength(3);
  for (const button of uploads.filter((button) => button.includes("for Scenes") || button.includes("for Props"))) {
    expect(button).toContain('aria-disabled="true"');
  }

  const adds = buttons(html).filter((button) => button.includes(">Add"));
  expect(adds).toHaveLength(3);
  for (const button of adds) expect(button).not.toContain('aria-disabled="true"');

  const lockedOff = renderToStaticMarkup(
    createElement(AssetProduction, { scriptLocked: false }, createElement("p", null, stageBlocks.assets.reason)),
  );
  expect(lockedOff).toContain(stageBlocks.assets.reason);
  expect(buttons(lockedOff).some((button) => button.includes(">Add"))).toBe(false);

  const parser = readFileSync("src/lib/assets/library-edit.ts", "utf8");
  expect(parser).not.toContain("parseExtractBlocks");
  expect(parser).not.toContain("notProps");
  expect(parser).not.toContain("slice(0, 3)");
  expect(parser).not.toContain("grokImage");
  expect(parser).not.toContain("enqueue");
  expect(parser).not.toContain("ledger_hold");

  const action = readFileSync("src/app/(studio)/episodes/[episodeId]/assets/library-actions.ts", "utf8");
  const body = action.slice(action.indexOf("export async function saveLibraryAsset"));
  expect(body.indexOf("requireMember")).toBeLessThan(body.indexOf("parseLibraryDraft"));
  expect(action).not.toContain("supabase/admin");
  expect(action).not.toContain("grokImage");
  expect(action).not.toContain("enqueue");
  expect(action).not.toContain("ledger_hold");
  expect(action).not.toContain("parseExtractBlocks");
  expect(action).not.toContain('from("jobs")');
  expect(action).not.toContain('from("facts")');
  expect(action).toContain("save_library_asset");

  const sql = readFileSync("supabase/migrations/20261205010000_save_library_asset.sql", "utf8");
  expect(sql).not.toContain("insert into public.jobs");
  expect(sql).not.toContain("insert into public.facts");
  expect(sql).not.toContain("grok");
  expect(sql).not.toContain("parseExtractBlocks");
  expect(sql).toContain("prompt_stale");
  expect(sql).toContain("''");
});
