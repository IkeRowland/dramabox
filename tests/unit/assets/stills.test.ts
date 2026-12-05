import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { AssetProduction } from "../../../src/components/assets/AssetProduction";
import { AssetLibraryPanel } from "../../../src/components/projects/AssetLibraryPanel";
import { generateAssetLabel, readyLibraryCount, readyTotalText } from "../../../src/lib/assets/production";
import {
  approveAssetStill,
  replaceAssetStill,
  stillReferenceId,
  type SheetFile,
} from "../../../src/lib/assets/sheet";
import { grokImageModel, type GrokJobPatch } from "../../../src/lib/grok/client";
import { spawnSubmit } from "../../../src/lib/jobs/spawn-submit";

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
  uploadAssetStill: async () => ({ error: null }),
  approveAssetStill: async () => ({ error: null }),
}));

vi.mock("../../../src/app/(studio)/(chrome)/projects/trash-actions", () => ({
  trashAssets: async () => ({ error: null }),
  restoreAssets: async () => ({ error: null }),
  deleteTrashedAssets: async () => ({ error: null }),
  emptyAssetTrash: async () => ({ error: null }),
}));

const scenePrompt = "flat ink wash\nAspect ratio: 9:16\ncomposed tall\nThe scene is empty.";
const propPrompt = "flat ink wash\nwhite background\nA brass key.";

test("an approved still is the shot reference and a replacement needs a new approval", () => {
  const previous: SheetFile = { id: "still-old", role: "still", storagePath: "org/project/library/old/still", approved: true };
  const next: SheetFile = { id: "still-new", role: "still", storagePath: "org/project/library/new/still", approved: false };
  const replaced = replaceAssetStill([previous, next]);
  expect(replaced.find((file) => file.id === "still-old")?.approved).toBe(false);
  expect(replaced).toHaveLength(2);
  expect(stillReferenceId(replaced)).toBeNull();

  const approved = approveAssetStill(replaced);
  expect(approved.find((file) => file.id === "still-old")?.approved).toBe(false);
  expect(approved.find((file) => file.id === "still-new")?.approved).toBe(true);
  expect(stillReferenceId(approved)).toBe("still-new");
  expect(stillReferenceId([{ id: "front-1", role: "front", storagePath: "org/project/library/job/sheet", approved: true }])).toBeNull();

  const ready = readyLibraryCount([
    { kind: "character", sheetApprovedAt: "2026-12-05T00:00:00Z" },
    { kind: "scene", files: [{ role: "still", approved: true }] },
    { kind: "prop", files: [{ role: "still", approved: false }] },
    { kind: "character", sheetApprovedAt: null },
  ]);
  expect(ready).toBe(2);
  expect(readyTotalText(4, ready)).toBe("2/4 ready");
});

test("a scene and a prop still send the stored prompt with no crop", async () => {
  const calls: Array<{ url: string; body: string }> = [];
  async function post(prompt: string, stage: "still") {
    calls.length = 0;
    await spawnSubmit("job-still", "org-1", {
      assertAllowed: async () => ({ ok: true }),
      openKey: async () => ({ ok: true, secret: "test-grok-key" }),
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), body: String(init?.body ?? "") });
        return Response.json({ data: [{ b64_json: "aGVsbG8=" }] });
      }) as typeof fetch,
      loadJob: async () => ({
        id: "job-still",
        organizationId: "org-1",
        stage,
        episodeId: null,
        extractKind: null,
        visualStyleId: null,
        stylePart: null,
        prompt,
        ownerImageRoles: [],
        assetId: "asset-1",
        projectId: "project-1",
      }),
      record: async () => undefined,
      recordStill: async () => true,
    });
    const body = JSON.parse(calls[0]?.body ?? "{}") as Record<string, unknown>;
    expect(calls[0]?.url).toBe("https://api.x.ai/v1/images/generations");
    expect(body.model).toBe(grokImageModel);
    expect(body.model).toBe("grok-imagine-image-2.0");
    expect(body.prompt).toBe(prompt);
    expect(Object.keys(body).sort()).toEqual(["model", "prompt", "response_format"]);
    expect(body).toMatchObject({ response_format: "b64_json" });
    expect(body).not.toHaveProperty("crop");
  }

  await post(scenePrompt, "still");
  expect(scenePrompt).toContain("Aspect ratio: 9:16");
  expect(scenePrompt).toContain("composed tall");
  expect(scenePrompt).toContain("The scene is empty.");
  await post(propPrompt, "still");
  expect(propPrompt).toContain("white background");

  const route = readFileSync("src/app/api/assets/[assetId]/generate/route.ts", "utf8");
  const sql = readFileSync("supabase/migrations/20261205110000_asset_stills.sql", "utf8");
  expect(route).not.toContain("grokImage");
  expect(route).not.toContain("ledger_hold");
  expect(route).not.toContain("A scene or prop still is a later step.");
  expect(route).toContain("enqueue_asset_still");
  expect(route).toContain("confirm: z.literal(true)");
  expect(route).not.toContain("episode_id");
  expect(sql).toContain("'still'");
  expect(sql).toContain("null");
  expect(sql).toContain("credit_charge");
  expect(sql).not.toContain("ledger_hold");
  const unused: GrokJobPatch["status"] = "succeeded";
  expect(unused).toBe("succeeded");
});

test("the library enables Generate for a scene and keeps a character from starting a still", () => {
  const html = renderToStaticMarkup(
    createElement(AssetLibraryPanel, {
      projectId: "00000000-0000-4000-8000-000000000010",
      scriptHref: null,
      assets: [
        {
          id: "00000000-0000-4000-8000-000000000012",
          name: "Ada",
          kind: "character",
          trashedAt: null,
          prompt: "A front-face close-up.",
        },
        {
          id: "00000000-0000-4000-8000-000000000013",
          name: "Market",
          kind: "scene",
          trashedAt: null,
          prompt: scenePrompt,
        },
      ],
    }),
  );

  const buttons = html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
  const character = buttons.find((button) => button.includes(`${generateAssetLabel} Ada`));
  const scene = buttons.find((button) => button.includes(`${generateAssetLabel} Market`));
  expect(character).toContain('aria-disabled="true"');
  expect(scene).not.toContain('aria-disabled="true"');
  expect(html).not.toContain("/episodes/");
  const panel = readFileSync("src/components/projects/AssetLibraryPanel.tsx", "utf8");
  const copy = readFileSync("src/lib/assets/production.ts", "utf8");
  expect(panel).toContain("generateSheetConfirm");
  expect(panel).toContain('body: JSON.stringify({ confirm: true })');
  expect(panel).not.toContain("/episodes/");
  expect(copy).toContain("Generate with Grok Imagine Image 2.0. xAI bills your Grok account.");
});

test("an episode scene can generate from the stored prompt and stays pending until the still is approved", () => {
  const pending = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "00000000-0000-4000-8000-000000000010",
      episodeId: "00000000-0000-4000-8000-000000000011",
      assets: [
        {
          id: "00000000-0000-4000-8000-000000000013",
          kind: "scene" as const,
          name: "Market",
          facts: { location: "Market", time: "Noon", description: "An empty street.", lighting: "Hard" },
          prompt: scenePrompt,
          files: [{ id: "still-1", role: "still" as const, storagePath: "org/project/library/job/still", approved: false }],
        },
      ],
    }),
  );
  expect(pending).toContain(scenePrompt);
  expect(pending).toContain("Pending");
  expect(pending).not.toContain(">Ready<");
  const pendingButtons = pending.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
  const generate = pendingButtons.find((button) => button.includes(`>${generateAssetLabel}</button>`));
  expect(generate).not.toContain('aria-disabled="true"');

  const ready = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "00000000-0000-4000-8000-000000000010",
      episodeId: "00000000-0000-4000-8000-000000000011",
      assets: [
        {
          id: "00000000-0000-4000-8000-000000000014",
          kind: "prop" as const,
          name: "Key",
          facts: { type: "object", description: "A brass key.", rank: "1" },
          prompt: propPrompt,
          files: [{ id: "still-2", role: "still" as const, storagePath: "org/project/library/job/still", approved: true }],
        },
      ],
    }),
  );
  expect(ready).toContain(">Ready<");
  expect(ready).toContain(propPrompt);
});
