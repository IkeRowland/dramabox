import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  describeAssetCopy,
  describePromptPackCopy,
  favoriteChoices,
  favoritesForOrganization,
  organizationFavoriteList,
  parseFavoriteMark,
  projectAssetList,
  type SourceAsset,
  type StoredFavorite,
} from "../../../src/lib/assets/favorites";

const sourceAssetId = "11111111-1111-4111-8111-111111111111";
const sourceFileId = "22222222-2222-4222-8222-222222222222";
const copyAssetId = "33333333-3333-4333-8333-333333333333";
const copyFileId = "44444444-4444-4444-8444-444444444444";
const callerOrg = "55555555-5555-4555-8555-555555555555";
const otherOrg = "66666666-6666-4666-8666-666666666666";
const targetProject = "77777777-7777-4777-8777-777777777777";
const otherProject = "88888888-8888-4888-8888-888888888888";

function sourceAsset(): SourceAsset {
  return {
    id: sourceAssetId,
    kind: "character",
    name: "Ada",
    facts: { role: "lead", appearance: "A calm face." },
    prompt: "A front-face portrait.",
    promptStale: false,
    sheetApprovedAt: "2026-12-05T00:00:00.000Z",
    files: [
      {
        id: sourceFileId,
        role: "front",
        storagePath: `${callerOrg}/old-project/library/${sourceAssetId}/${sourceFileId}`,
        approved: true,
      },
    ],
  };
}

test("a pure copy gets a new asset id, the same facts and prompt, and new file ids", () => {
  const source = sourceAsset();
  let step = 0;
  const copy = describeAssetCopy(source, { organizationId: callerOrg, projectId: targetProject }, () => {
    const id = step === 0 ? copyAssetId : copyFileId;
    step += 1;
    return id;
  });

  expect(copy.id).toBe(copyAssetId);
  expect(copy.id).not.toBe(source.id);
  expect(copy.facts).toEqual(source.facts);
  expect(copy.prompt).toBe(source.prompt);
  expect(copy.files.map((file) => file.id)).toEqual([copyFileId]);
  expect(copy.files[0]?.id).not.toBe(source.files[0]?.id);
  expect(copy.files[0]?.approved).toBe(true);
  expect(copy.files[0]?.sourcePath).toBe(source.files[0]?.storagePath);
  expect(copy.files[0]?.storagePath).toBe(
    `${callerOrg}/${targetProject}/library/${copyAssetId}/${copyFileId}`,
  );
});

test("changing the copy name does not change the source name", () => {
  const source = sourceAsset();
  const copy = describeAssetCopy(source, { organizationId: callerOrg, projectId: targetProject }, () =>
    crypto.randomUUID(),
  );
  copy.name = "Renamed";
  copy.facts.role = "extra";
  expect(source.name).toBe("Ada");
  expect(source.facts.role).toBe("lead");
});

test("an asset with no files still copies the row and an empty file list", () => {
  const source = sourceAsset();
  source.files = [];
  const copy = describeAssetCopy(source, { organizationId: callerOrg, projectId: targetProject }, () => copyAssetId);
  expect(copy.id).toBe(copyAssetId);
  expect(copy.id).not.toBe(source.id);
  expect(copy.files).toEqual([]);
  expect(copy.prompt).toBe(source.prompt);
});

test("a prompt pack copy is a new row with the same name and body", () => {
  const source = { id: sourceAssetId, name: "House rules", body: "Keep the rooms quiet." };
  const copy = describePromptPackCopy(source, callerOrg, () => copyAssetId);
  expect(copy.id).not.toBe(source.id);
  expect(copy.name).toBe(source.name);
  expect(copy.body).toBe(source.body);
  expect(copy.sourceId).toBe(source.id);
  copy.name = "Other rules";
  expect(source.name).toBe("House rules");
});

test("a favorite query given two organizations returns only the caller's rows", () => {
  const rows: StoredFavorite[] = [
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      organizationId: callerOrg,
      assetId: sourceAssetId,
      promptPackId: null,
      assetName: "Ada",
      assetKind: "character",
      packName: null,
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      organizationId: otherOrg,
      assetId: null,
      promptPackId: sourceFileId,
      assetName: null,
      assetKind: null,
      packName: "Other house",
    },
  ];
  const visible = favoritesForOrganization(rows, callerOrg);
  expect(visible).toEqual([rows[0]]);
  expect(favoriteChoices(rows, callerOrg)).toEqual([
    { id: rows[0]?.id, label: "Character · Ada" },
  ]);
  expect(favoriteChoices(rows, otherOrg)).toEqual([
    { id: rows[1]?.id, label: "Prompt pack · Other house" },
  ]);
});

test("the library list is the project assets and is a different array from the favorites", () => {
  const library = projectAssetList(
    [
      { id: sourceAssetId, projectId: targetProject, name: "Ada" },
      { id: sourceFileId, projectId: otherProject, name: "Bea" },
    ],
    targetProject,
  );
  const favorites = organizationFavoriteList(
    [
      { id: "fav-caller", organizationId: callerOrg, label: "Character · Ada" },
      { id: "fav-other", organizationId: otherOrg, label: "Prompt pack · Other house" },
    ],
    callerOrg,
  );
  expect(library).toEqual([{ id: sourceAssetId, projectId: targetProject, name: "Ada" }]);
  expect(favorites).toEqual([{ id: "fav-caller", organizationId: callerOrg, label: "Character · Ada" }]);
  expect(library).not.toBe(favorites);
  expect(library).not.toEqual(favorites);
});

test("a mark is exactly an asset id or a prompt pack id", () => {
  expect(parseFavoriteMark({ assetId: sourceAssetId })).toEqual({ assetId: sourceAssetId });
  expect(parseFavoriteMark({ promptPackId: sourceFileId })).toEqual({ promptPackId: sourceFileId });
  expect(parseFavoriteMark({ assetId: sourceAssetId, promptPackId: sourceFileId })).toBeNull();
  expect(parseFavoriteMark({})).toBeNull();
  expect(parseFavoriteMark({ assetId: sourceAssetId, organizationId: callerOrg })).toBeNull();
});

test("the copy action stores bytes in productions and does not call an image model", () => {
  const action = readFileSync("src/app/(studio)/(chrome)/projects/favorite-actions.ts", "utf8");
  const dialog = readFileSync("src/components/projects/NewProjectDialog.tsx", "utf8");
  const page = readFileSync("src/app/(studio)/(chrome)/projects/[projectId]/page.tsx", "utf8");
  expect(action).toContain('const productionsBucket = "productions"');
  expect(action).toContain(".from(productionsBucket)");
  expect(action).toContain("set_project_prompt_pack");
  expect(action).toContain("prompt_pack_id: copy.id");
  expect(action).not.toContain("style-references");
  expect(action).not.toContain("api.x.ai");
  expect(action).not.toContain("muapi");
  expect(action).not.toContain("grok");
  expect(dialog).not.toContain("supabase/admin");
  expect(dialog).toContain("copyFavorite");
  expect(page).toContain('.eq("project_id", projectId)');
  expect(page).toContain('.from("assets")');
  expect(page).toContain('.from("favorites")');
});
