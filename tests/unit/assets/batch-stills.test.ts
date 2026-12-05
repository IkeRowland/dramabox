import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { AssetProduction, BatchStillDialog } from "../../../src/components/assets/AssetProduction";
import type { LinkedAsset } from "../../../src/lib/assets/production";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import {
  batchBillLine,
  batchCountLine,
  batchEligible,
  batchImageModel,
  batchStillTitle,
  cancelledBatchIds,
  capRefusal,
  keyRefusal,
  planRefusal,
  planBatchStarts,
  runBatch,
  type BatchCandidate,
} from "../../../src/lib/assets/batch";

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

function buttons(html: string): string[] {
  return html.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
}

function buttonWith(html: string, label: string): string {
  return buttons(html).find((button) => button.includes(`>${label}`) || button.includes(`>${label}<`)) ?? "";
}

function candidate(overrides: Partial<BatchCandidate> & Pick<BatchCandidate, "id" | "name" | "kind">): BatchCandidate {
  return {
    prompt: "Ink wash. A stored still prompt.",
    promptStale: false,
    sheetApprovedAt: null,
    files: [],
    ...overrides,
  };
}

test("a cap that allows one more job starts one asset and leaves the rest", () => {
  const planned = planBatchStarts(
    [
      { id: "cora", name: "Cora" },
      { id: "ada", name: "Ada" },
      { id: "bea", name: "Bea" },
    ],
    1,
    2,
  );
  expect(planned.start).toEqual(["ada"]);
  expect(planned.unstarted).toEqual(["bea", "cora"]);
  expect(cancelledBatchIds()).toEqual([]);
});

test("the batch stops on a plan, key, or concurrency refusal and skips an open-facts refusal", async () => {
  const ids = ["ada", "bea", "cora"];
  const seen: string[] = [];
  const stopped = await runBatch(ids, async (id) => {
    seen.push(id);
    if (id === "bea") return { ok: false, message: capRefusal };
    return { ok: true, jobId: id };
  });
  expect(seen).toEqual(["ada", "bea"]);
  expect(stopped.started).toEqual(["ada"]);
  expect(stopped.refusal).toBe("Too many jobs are already running.");

  const plan = await runBatch(["ada"], async () => ({ ok: false, message: planRefusal }));
  expect(plan.started).toEqual([]);
  expect(plan.refusal).toBe("A plan is required.");

  const key = await runBatch(["ada"], async () => ({ ok: false, message: keyRefusal }));
  expect(key.started).toEqual([]);
  expect(key.refusal).toBe("A Grok key is required.");

  const skipped = await runBatch(ids, async (id) => {
    if (id === "ada") return { ok: false, message: "Decide the open facts first. Hair is open." };
    if (id === "cora") return { ok: false, message: capRefusal };
    return { ok: true, jobId: id };
  });
  expect(skipped.started).toEqual(["bea"]);
  expect(skipped.refusal).toBe(capRefusal);
});

test("the confirm names the count, the image model, the aspect ratio, and the Grok bill", () => {
  const html = renderToStaticMarkup(
    createElement(BatchStillDialog, {
      count: 2,
      aspectRatio: "16:9",
      pending: false,
      onCancel() {
        return undefined;
      },
      onConfirm() {
        return undefined;
      },
    }),
  );
  expect(html).toContain('role="dialog"');
  expect(html).toContain(batchStillTitle);
  expect(html).toContain(batchCountLine(2));
  expect(html).toContain("2 stills will start.");
  expect(html).toContain(batchImageModel);
  expect(html).toContain("Grok Imagine Image 2.0");
  expect(html).toContain("16:9");
  expect(html).toContain(batchBillLine);
  expect(html).toContain("xAI bills your Grok account.");
  expect(html).toContain(">Cancel<");
  expect(html).not.toContain("credit");
  expect(html).not.toContain("$");
  expect(html).not.toContain("sandbox");
  expect(html).not.toContain("modal");
});

test("only a locked asset with a stored prompt and no approved still can start", () => {
  const readyCharacter = candidate({ id: "lin", name: "Lin", kind: "character" });
  const stale = candidate({ id: "stale", name: "Stale", kind: "character", promptStale: true });
  const approved = candidate({
    id: "done",
    name: "Done",
    kind: "character",
    sheetApprovedAt: "2026-12-05T00:00:00Z",
  });
  const blank = candidate({ id: "blank", name: "Blank", kind: "scene", prompt: "  " });
  const scene = candidate({ id: "road", name: "Abuja road", kind: "scene" });
  const approvedStill = candidate({
    id: "home",
    name: "Home",
    kind: "scene",
    files: [{ role: "still", approved: true }],
  });
  expect(batchEligible([readyCharacter, stale, approved, blank, scene, approvedStill], "character").map((asset) => asset.id)).toEqual([
    "lin",
  ]);
  expect(batchEligible([readyCharacter, stale, approved, blank, scene, approvedStill], "scene").map((asset) => asset.id)).toEqual([
    "road",
  ]);
  expect(batchEligible([readyCharacter], "prop")).toEqual([]);

  const facts = { role: "protagonist", appearance: "A narrow face.", styling: "A grey coat." };
  const locked = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: true,
      projectId: "project-1",
      episodeId: "episode-1",
      aspectRatio: "9:16",
      assets: [
        { ...readyCharacter, facts, files: [] },
        { ...scene, facts: { description: "An empty road.", lighting: "Noon." }, files: [] },
      ] as LinkedAsset[],
    }),
  );
  expect(buttonWith(locked, "Build all assets")).not.toContain('aria-disabled="true"');
  expect(buttonWith(locked, "Re-build all assets")).not.toContain('aria-disabled="true"');
  expect(locked).not.toContain("Batch characters");
  expect(locked).not.toContain("Re-extract characters");
  expect(locked).not.toContain(batchBillLine);

  const closed = renderToStaticMarkup(
    createElement(AssetProduction, {
      scriptLocked: false,
      projectId: "project-1",
      episodeId: "episode-1",
      assets: [{ ...readyCharacter, facts: { role: "protagonist" }, files: [] }] as LinkedAsset[],
    }),
  );
  expect(buttonWith(closed, "Build all assets")).toContain('aria-disabled="true"');
  expect(buttonWith(closed, "Re-build all assets")).toContain('aria-disabled="true"');
  expect(closed).not.toContain("Batch characters");

  const videos = renderToStaticMarkup(createElement(VideoProduction, { aspectRatio: "16:9", resolution: "720p" }));
  expect(buttonWith(videos, "Batch videos")).toContain('aria-disabled="true"');
});

test("the batch reuses one generate at a time and does not call xAI from the planner", () => {
  const planner = readFileSync("src/lib/assets/batch.ts", "utf8");
  const surface = readFileSync("src/components/assets/AssetProduction.tsx", "utf8");
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/assets/page.tsx", "utf8");
  for (const source of [planner, surface, page]) {
    expect(source).not.toContain("ledger_hold");
    expect(source).not.toContain("muapi");
    expect(source).not.toContain("api.x.ai");
    expect(source).not.toContain("enqueue");
  }
  expect(planner).not.toContain("fetch(");
  expect(surface).toContain("/api/assets/${asset.id}/generate");
  expect(surface).toContain("confirm: true");
  expect(surface).not.toContain("/api/assets/batch");
  expect(surface).not.toContain("Batch characters");
  expect(page).toContain("aspect_ratio");
  expect(page).not.toContain(".update(");
});
