import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { AssetProduction } from "../../../src/components/assets/AssetProduction";
import {
  approveCharacterSheet,
  portraitNeedsSheet,
  replaceCharacterSheet,
  sheetReferenceIds,
  sheetStorageKey,
  type SheetFile,
} from "../../../src/lib/assets/sheet";
import { generateSheetConfirm, readyCharacterCount, readyTotalText, sheetRequiredCopy } from "../../../src/lib/assets/production";
import { grokImageModel } from "../../../src/lib/grok/client";
import { spawnSubmit } from "../../../src/lib/jobs/spawn-submit";
import type { GrokJobPatch } from "../../../src/lib/grok/client";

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
}));

const now = "2026-12-05T00:00:00.000Z";
const stored = "Ink wash\nA front-face close-up and three equal-height full-body views, front, side, and back.";

test("approved front and angle ids are the sheet payload, and a portrait is not", () => {
  const front: SheetFile = { id: "front-1", role: "front", storagePath: "org/project/library/job/sheet", approved: false };
  const angle: SheetFile = { id: "angle-1", role: "angle", storagePath: front.storagePath, approved: false };
  const approved = approveCharacterSheet([front, angle], now, "angle-new");
  expect(approved.sheetApprovedAt).toBe(now);
  expect(sheetReferenceIds(approved.files)).toEqual(["front-1", "angle-1"]);
  expect(approved.files.some((file) => file.id === "angle-new")).toBe(false);

  const generated = approveCharacterSheet([front], now, "angle-2");
  expect(generated.sheetApprovedAt).toBe(now);
  expect(sheetReferenceIds(generated.files)).toEqual(["front-1", "angle-2"]);
  expect(generated.files.find((file) => file.id === "angle-2")?.storagePath).toBe(front.storagePath);

  const portrait: SheetFile = { id: "portrait-1", role: "front", storagePath: "org/project/library/job/portrait", approved: false };
  const pending = approveCharacterSheet([portrait], now, "angle-3");
  expect(pending.sheetApprovedAt).toBeNull();
  expect(sheetReferenceIds(pending.files)).toEqual([]);
  expect(pending.files.map((file) => file.id)).toEqual(["portrait-1"]);
  expect(portraitNeedsSheet(pending.files)).toBe(true);

  const replaced = replaceCharacterSheet(generated.files);
  expect(replaced.sheetApprovedAt).toBeNull();
  expect(replaced.files.find((file) => file.id === "front-1")?.approved).toBe(false);
  expect(replaced.files.map((file) => file.id)).toContain("front-1");
  expect(sheetReferenceIds(replaced.files)).toEqual([]);

  expect(
    sheetStorageKey({
      organizationId: "org",
      projectId: "project",
      episodeId: null,
      jobId: "job",
      fileName: "sheet",
    }),
  ).toBe("org/project/library/job/sheet");
  expect(readyCharacterCount([
    { kind: "character", sheetApprovedAt: now },
    { kind: "scene", sheetApprovedAt: now },
    { kind: "prop", sheetApprovedAt: null },
  ])).toBe(1);
  expect(readyTotalText(3, 1)).toBe("1/3 ready");
});

test("generate posts the stored prompt to Grok Imagine Image and writes no ledger row", async () => {
  const calls: Array<{ url: string; body: string }> = [];
  const records: GrokJobPatch[] = [];
  await spawnSubmit("job-sheet", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret: "test-grok-key" }),
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), body: String(init?.body ?? "") });
      return Response.json({ data: [{ b64_json: "aGVsbG8=" }] });
    }) as typeof fetch,
    loadJob: async () => ({
      id: "job-sheet",
      organizationId: "org-1",
      stage: "sheet",
      episodeId: null,
      extractKind: null,
      visualStyleId: null,
      stylePart: null,
      prompt: stored,
      ownerImageRoles: [],
      assetId: "asset-1",
      projectId: "project-1",
    }),
    record: async (_job, patch) => {
      records.push(patch);
    },
    recordSheet: async () => true,
  });

  expect(calls).toHaveLength(1);
  const body = JSON.parse(calls[0]?.body ?? "{}") as { model?: string; prompt?: string };
  expect(calls[0]?.url).toBe("https://api.x.ai/v1/images/generations");
  expect(body.model).toBe(grokImageModel);
  expect(body.model).toBe("grok-imagine-image-2.0");
  expect(body.prompt).toBe(stored);
  expect(records[0]?.model_id).toBe(grokImageModel);
  expect(records[0]?.status).toBe("succeeded");
  for (const patch of records) {
    expect(patch).not.toHaveProperty("credit_charge");
    expect(patch).not.toHaveProperty("amount_usd");
  }

  const route = readFileSync("src/app/api/assets/[assetId]/generate/route.ts", "utf8");
  const submit = readFileSync("src/lib/jobs/spawn-submit.ts", "utf8");
  const sql = readFileSync("supabase/migrations/20261205100000_asset_files.sql", "utf8");
  expect(route).not.toContain("grokImage");
  expect(route).not.toContain("ledger_hold");
  expect(route).toContain("spawnSubmit");
  expect(route).toContain("enqueue_character_sheet");
  expect(submit).not.toContain("ledger_hold");
  expect(sql).not.toContain("ledger_hold");
  expect(sql).toContain("'sheet'");
  expect(sql).toContain("credit_charge");
  expect(sql).toContain("amount_usd");
  expect(generateSheetConfirm).toBe("Generate with Grok Imagine Image 2.0. xAI bills your Grok account.");
});

test("a moderated character sheet is sent again in plain clothes", async () => {
  const prompts: string[] = [];
  const records: GrokJobPatch[] = [];
  await spawnSubmit("job-sheet", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret: "test-grok-key" }),
    fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as { prompt?: string };
      prompts.push(body.prompt ?? "");
      if (prompts.length === 1) {
        return Response.json(
          { code: "imagine:content-moderated", error: "Generated image rejected by content moderation." },
          { status: 400 },
        );
      }
      return Response.json({ data: [{ b64_json: "aGVsbG8=" }] });
    }) as typeof fetch,
    loadJob: async () => ({
      id: "job-sheet",
      organizationId: "org-1",
      stage: "sheet",
      episodeId: null,
      extractKind: null,
      visualStyleId: null,
      stylePart: null,
      prompt: stored,
      ownerImageRoles: [],
      assetId: "asset-1",
      projectId: "project-1",
    }),
    record: async (_job, patch) => {
      records.push(patch);
    },
    recordSheet: async () => true,
  });

  expect(prompts).toHaveLength(2);
  expect(prompts[0]).toBe(stored);
  expect(prompts[1]).toContain("plain long-sleeve shirt");
  expect(records.at(-1)?.status).toBe("succeeded");
  expect(records.at(-1)?.output_text).toBe("aGVsbG8=");
});

test("a portrait stays pending and says a sheet is required", () => {
  const html = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "00000000-0000-4000-8000-000000000010",
      episodeId: "00000000-0000-4000-8000-000000000011",
      assets: [
        {
          id: "00000000-0000-4000-8000-000000000012",
          kind: "character" as const,
          name: "Ada",
          facts: { role: "protagonist", appearance: "A calm face.", styling: "A grey coat." },
          prompt: stored,
          files: [{ id: "portrait-1", role: "front" as const, storagePath: "org/project/library/job/portrait", approved: false }],
        },
      ],
    }),
  );

  expect(html).toContain(sheetRequiredCopy);
  expect(html).toContain("Pending");
  expect(html).not.toContain(">Ready<");
  expect(html).toContain(stored);
});
