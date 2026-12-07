import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoBatchDialog, VideoProduction } from "../../../src/components/shots/VideoProduction";
import { grokKeyRequiredMessage, planRequiredMessage } from "../../../src/lib/jobs/generation-gate";
import {
  cancelledVideoBatchIds,
  planVideoBatch,
  runVideoBatch,
  videoBatchBillLine,
  videoBatchEligible,
  videoBatchSeconds,
  videoBatchTitle,
  videoCapRefusal,
  videoRefusalStops,
  type VideoBatchShot,
} from "../../../src/lib/shots/batch";
import { sameWayReason } from "../../../src/lib/shots/direction";
import type { ProductionShot } from "../../../src/lib/shots/production";
import { videoModelLabel } from "../../../src/lib/shots/production";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

function buttons(html: string): string[] {
  return html.match(/<button\b[\s\S]*?<\/button>/g) ?? [];
}

function buttonWith(html: string, label: string): string {
  return buttons(html).find((button) => button.includes(`>${label}`) || button.includes(`>${label}<`)) ?? "";
}

function shot(
  id: string,
  number: number,
  durationMs: number,
  overrides: Partial<VideoBatchShot> = {},
): VideoBatchShot {
  return {
    id,
    number,
    durationMs,
    status: "motion_accepted",
    blockReason: null,
    characterSheetApprovedAt: [],
    sceneHasApprovedStill: true,
    ...overrides,
  };
}

function surfaceShot(batch: VideoBatchShot): ProductionShot {
  return {
    id: batch.id,
    number: batch.number,
    description: "Sub-shot 1. Ada waits.",
    atmosphere: "Quiet.",
    shotType: "wide",
    cameraAngle: "eye level",
    cameraMovement: "hold",
    durationMs: batch.durationMs,
    videoPrompt: null,
    spokenLines: [],
    references: [],
    status: batch.status as ProductionShot["status"],
    blockReason: batch.blockReason,
    directionOverride: batch.directionOverride,
    coverageOverride: batch.coverageOverride,
    characterSheetApprovedAt: batch.characterSheetApprovedAt,
    sceneHasApprovedStill: batch.sceneHasApprovedStill,
  };
}

test("a cap of 2 with one job running starts one eligible shot and leaves a blocked shot out of the duration", () => {
  const shots = [
    shot("third", 3, 10000),
    shot("first", 1, 8000),
    shot("second", 2, 9000),
    shot("blocked", 4, 50000, { status: "blocked", blockReason: "Both faces look the same way." }),
    shot("draft", 5, 40000, { sceneHasApprovedStill: false }),
    shot("cut", 6, 30000, { blockReason: "Continuity is blocked." }),
    shot("eyed", 7, 7000, { blockReason: sameWayReason, directionOverride: true }),
  ];
  expect(planVideoBatch(shots, 1, 2)).toEqual(["first"]);
  expect(videoBatchEligible(shots).map((item) => item.id)).toEqual(["first", "second", "third", "eyed"]);
  expect(videoBatchSeconds(shots, 1, 2)).toBe(8);
  expect(videoBatchSeconds(shots, 0, 2)).toBe(17);
  expect(cancelledVideoBatchIds()).toEqual([]);
  expect(planVideoBatch(shots, 2, 2)).toEqual([]);
});

test("a concurrency, plan, or key refusal stops the rest of the batch", async () => {
  const ids = ["first", "second", "third"];
  const seen: string[] = [];
  const stopped = await runVideoBatch(ids, async (id) => {
    seen.push(id);
    if (id === "second") return { ok: false, message: videoCapRefusal };
    return { ok: true, jobId: id };
  });
  expect(seen).toEqual(["first", "second"]);
  expect(stopped.started).toEqual(["first"]);
  expect(stopped.refusal).toBe(videoCapRefusal);
  expect(videoRefusalStops(videoCapRefusal)).toBe(true);

  const plan = await runVideoBatch(["first", "second"], async () => ({ ok: false, message: planRequiredMessage }));
  expect(plan.started).toEqual([]);
  expect(plan.refusal).toBe("A plan is required.");
  expect(videoRefusalStops(planRequiredMessage)).toBe(true);

  const key = await runVideoBatch(["first", "second"], async () => ({ ok: false, message: grokKeyRequiredMessage }));
  expect(key.started).toEqual([]);
  expect(key.refusal).toBe("A Grok key is required.");
  expect(videoRefusalStops(`${planRequiredMessage} ${grokKeyRequiredMessage}`)).toBe(true);
});

test("the confirm names the model and the Grok bill and has no credit amount", () => {
  const html = renderToStaticMarkup(
    createElement(VideoBatchDialog, {
      startCount: 1,
      eligibleCount: 3,
      secondsLabel: "8s",
      resolution: "720p",
      running: 1,
      cap: 2,
      pending: false,
      message: "",
      onDismiss() {
        return undefined;
      },
      onConfirm() {
        return undefined;
      },
    }),
  );
  expect(html).toContain('role="dialog"');
  expect(html).toContain(videoBatchTitle);
  expect(html).toContain("Generate videos");
  expect(html).toContain("1 of 3 will start. The rest wait for a free job slot.");
  expect(html).toContain("8s");
  expect(html).toContain(videoModelLabel);
  expect(html).toContain("Grok Imagine Video 1.5");
  expect(html).toContain("720p");
  expect(html).toContain("Running 1 of 2.");
  expect(html).toContain(videoBatchBillLine);
  expect(html).toContain("xAI bills your Grok account.");
  expect(html).toContain(">Cancel<");
  expect(buttonWith(html, "Generate videos")).not.toContain('disabled=""');
  expect(html).not.toContain("credit");
  expect(html).not.toContain("$");
  expect(html).not.toContain("sandbox");

  const capped = renderToStaticMarkup(
    createElement(VideoBatchDialog, {
      startCount: 0,
      eligibleCount: 3,
      secondsLabel: "0s",
      resolution: "720p",
      running: 2,
      cap: 2,
      pending: false,
      message: "",
      onDismiss() {
        return undefined;
      },
      onConfirm() {
        return undefined;
      },
    }),
  );
  expect(capped).toContain("Too many jobs are already running.");
  expect(capped).toContain("Running 2 of 2.");
  expect(buttonWith(capped, "Generate videos")).toContain('disabled=""');
  expect(capped).not.toContain("credit");
});

test("batch videos enables for an accepted shot and stays closed for prompts and select", () => {
  const ready = shot("first", 1, 8000);
  const html = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [surfaceShot(ready)],
      runningJobs: 1,
      concurrencyCap: 2,
    }),
  );
  expect(buttonWith(html, "Batch videos")).not.toContain('aria-disabled="true"');
  expect(buttonWith(html, "Batch prompts")).toContain('aria-disabled="true"');
  expect(buttonWith(html, "Select")).toContain('aria-disabled="true"');
  expect(html).not.toContain('role="dialog"');
  expect(html).not.toContain(videoBatchBillLine);

  const blocked = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      shots: [surfaceShot(shot("blocked", 1, 8000, { status: "blocked", blockReason: sameWayReason }))],
      runningJobs: 0,
      concurrencyCap: 2,
    }),
  );
  expect(buttonWith(blocked, "Batch videos")).toContain('aria-disabled="true"');
});

test("the planner does not call xAI and confirm posts one video route per shot", () => {
  const planner = readFileSync("src/lib/shots/batch.ts", "utf8");
  const surface = readFileSync("src/components/shots/VideoProduction.tsx", "utf8");
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/shots/page.tsx", "utf8");
  for (const source of [planner, surface, page]) {
    expect(source).not.toContain("ledger_hold");
    expect(source).not.toContain("muapi");
    expect(source).not.toContain("api.x.ai");
  }
  expect(planner).not.toContain("fetch(");
  expect(surface).toContain("/api/shots/${id}/video");
  expect(surface).toContain("confirm: true");
  expect(surface).not.toContain("/api/shots/batch");
  expect(page).toContain("concurrency_cap");
  expect(page).toContain('"queued", "running"');
  expect(page).not.toContain(".insert(");
  expect(page).not.toContain(".update(");
});
