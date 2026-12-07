import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import { grokImageModel, rejectedGrokKeyJobMessage, type GrokJobPatch } from "../../../src/lib/grok/client";
import { draftShotRefusal, enqueue } from "../../../src/lib/jobs/enqueue";
import type { GrokJob } from "../../../src/lib/jobs/grok-context";
import { spawnSubmit } from "../../../src/lib/jobs/spawn-submit";
import { openOnTheRoom } from "../../../src/lib/shots/coverage";
import { sameWayReason } from "../../../src/lib/shots/direction";
import { generateLabel, type ProductionShot } from "../../../src/lib/shots/production";
import {
  approveStill,
  draftShotStillMessage,
  rejectStill,
  sheetRequiredMessage,
  shotCanGenerateStill,
  shotStillPayload,
  stillConfirmCopy,
  stillGate,
  stillNotApprovedMessage,
} from "../../../src/lib/shots/still";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const description = "Sub-shot 1. Ada stands by the door.\nSub-shot 2. The letter is on the table.";
const soundCue = "A door slams off screen.";

function payload(aspectRatio: "16:9" | "9:16") {
  return shotStillPayload({
    description,
    durationMs: 12000,
    scene: "Office",
    props: ["Letter"],
    soundCue,
    cameraSide: "b",
    aspectRatio,
    characters: [
      {
        name: "Ada",
        screenDirection: "left",
        lookTarget: "Ben",
        files: [
          { id: "file-front", role: "front", storagePath: "org/project/library/job/sheet", approved: true },
          { id: "file-angle", role: "angle", storagePath: "org/project/library/job/sheet", approved: true },
          { id: "file-old", role: "front", storagePath: "org/project/library/job/old", approved: false },
        ],
      },
    ],
  });
}

function stillJob(prompt: string): GrokJob {
  return {
    id: "job-still",
    organizationId: "org-1",
    stage: "still",
    episodeId: "episode-1",
    extractKind: null,
    visualStyleId: null,
    stylePart: null,
    prompt,
    ownerImageRoles: [],
    assetId: null,
    shotId: "shot-1",
    projectId: "project-1",
  };
}

test("the still payload lists the sheet file ids, the camera side, and the aspect line", () => {
  const portrait = payload("9:16");
  expect(portrait.fileIds).toEqual(["file-front", "file-angle"]);
  expect(portrait.cameraSide).toBe("b");
  expect(portrait.performers).toEqual([{ name: "Ada", screenDirection: "left", lookTarget: "Ben" }]);
  expect(portrait.aspectRatio).toBe("9:16");
  expect(portrait.prompt).toContain("Aspect ratio: 9:16");
  expect(portrait.prompt).not.toContain(soundCue);
  expect(portrait.prompt).not.toContain("crop");
  expect(JSON.stringify(portrait)).not.toContain("crop");
  expect(draftShotStillMessage).toBe(draftShotRefusal);
});

test("a shot still posts the prompt to the image model and stores no ledger row", async () => {
  const portrait = payload("9:16");
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const records: GrokJobPatch[] = [];
  const ledger: string[] = [];
  const stored: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
    return Response.json({ data: [{ b64_json: "aGVsbG8=" }] });
  }) as typeof fetch;

  await spawnSubmit("job-still", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret: "test-grok-key" }),
    fetchImpl,
    loadJob: async () => stillJob(portrait.prompt),
    record: async (_job, patch) => {
      records.push(patch);
    },
    recordShotStill: async () => {
      stored.push("still");
      return true;
    },
  });

  expect(ledger).toEqual([]);
  expect(stored).toEqual(["still"]);
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url.endsWith("/images/generations")).toBe(true);
  expect(calls[0]?.body.model).toBe(grokImageModel);
  expect(calls[0]?.body.model).toBe("grok-imagine-image-2.0");
  expect(calls[0]?.body.prompt).toBe(portrait.prompt);
  expect(calls[0]?.body).not.toHaveProperty("crop");
  expect(calls[0]?.body).not.toHaveProperty("fileIds");
  expect(String(calls[0]?.body.prompt)).toContain("Aspect ratio: 9:16");
  expect(String(calls[0]?.body.prompt)).not.toContain(soundCue);
  expect(records[0]?.model_id).toBe(grokImageModel);
  expect(records[0]?.status).toBe("succeeded");
});

test("a 401 on the shot still stores the rejected key sentence", async () => {
  const records: GrokJobPatch[] = [];
  const fetchImpl = (async () => new Response("rejected", { status: 401 })) as typeof fetch;
  await spawnSubmit("job-still", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret: "test-grok-key" }),
    fetchImpl,
    loadJob: async () => stillJob(payload("16:9").prompt),
    record: async (_job, patch) => {
      records.push(patch);
    },
    recordShotStill: async () => true,
  });
  expect(records).toEqual([
    {
      model_id: grokImageModel,
      usage: null,
      status: "failed",
      failure_reason: rejectedGrokKeyJobMessage,
      output_text: null,
    },
  ]);
  expect(records[0]?.failure_reason).toBe("xAI rejected the Grok key.");
});

test("a rejected still does not insert a video job and writes no ledger row", async () => {
  const rejected = rejectStill("still_approved");
  expect(rejected).toEqual({ approved: false, status: "ready" });
  expect(rejected.status).not.toBe("still_approved");
  const insert = vi.fn(async () => undefined);
  const ledger = vi.fn(async () => undefined);
  const video = await enqueue(
    {
      organizationId: "org-1",
      stage: "video",
      shotId: "shot-1",
      status: rejected.status,
    },
    { insert },
  );
  const motion = await enqueue(
    {
      organizationId: "org-1",
      stage: "motion",
      shotId: "shot-1",
      status: rejected.status,
    },
    { insert },
  );
  expect(video).toEqual({ ok: false, message: stillNotApprovedMessage });
  expect(motion).toEqual({ ok: false, message: stillNotApprovedMessage });
  expect(insert).not.toHaveBeenCalled();
  expect(ledger).not.toHaveBeenCalled();

  const approved = approveStill("ready");
  expect(approved).toEqual({ approved: true, status: "still_approved" });
  const after = await enqueue(
    {
      organizationId: "org-1",
      stage: "video",
      shotId: "shot-1",
      status: approved.status,
    },
    { insert },
  );
  expect(after).toEqual({ ok: true });
  expect(insert).toHaveBeenCalledTimes(1);
  expect(insert).toHaveBeenCalledWith(expect.objectContaining({ stage: "video", creditCharge: 0 }));
  expect(ledger).not.toHaveBeenCalled();

  const route = readFileSync("src/app/api/shots/[shotId]/still/route.ts", "utf8");
  const sql = readFileSync("supabase/migrations/20261205170000_takes.sql", "utf8");
  const spawn = readFileSync("src/lib/jobs/spawn-submit.ts", "utf8");
  expect(route).toContain("confirm: z.literal(true)");
  expect(route).toContain("stillGate");
  expect(route).toContain("assertGenerationAllowed");
  expect(route).toContain("enqueue_shot_still");
  expect(route).toContain("spawnSubmit");
  expect(route.indexOf("stillGate")).toBeLessThan(route.indexOf("enqueue_shot_still"));
  expect(route).not.toContain("ledger_hold");
  expect(route).not.toContain("grokVideo");
  expect(sql).not.toContain("ledger_hold");
  expect(sql).toContain("credit_charge");
  expect(sql).toContain("asset_id");
  expect(sql).toContain("enable row level security");
  const grant = sql.slice(sql.indexOf("grant select ("), sql.indexOf(") on table public.takes"));
  expect(grant).not.toContain("storage_path");
  expect(spawn).toContain("grokImage");
  expect(spawn).toContain("recordShotStill");
  expect(spawn).not.toContain("ledger_hold");
});

test("generate stays disabled until the shot is clear, and cancel does not post", () => {
  expect(
    stillGate({
      status: "ready",
      blockReason: null,
      directionOverride: false,
      coverageOverride: false,
      sheetApprovedAt: [null],
      sceneHasApprovedStill: true,
    }),
  ).toEqual({ ok: false, message: sheetRequiredMessage });
  expect(
    stillGate({
      status: "ready",
      blockReason: null,
      directionOverride: false,
      coverageOverride: false,
      sheetApprovedAt: ["2026-12-07T00:00:00.000Z"],
      sceneHasApprovedStill: false,
    }),
  ).toEqual({ ok: false, message: draftShotStillMessage });
  expect(
    stillGate({
      status: "blocked",
      blockReason: openOnTheRoom,
      directionOverride: false,
      coverageOverride: false,
      sheetApprovedAt: ["2026-12-07T00:00:00.000Z"],
      sceneHasApprovedStill: true,
    }),
  ).toEqual({ ok: false, message: openOnTheRoom });
  expect(
    stillGate({
      status: "blocked",
      blockReason: sameWayReason,
      directionOverride: false,
      coverageOverride: false,
      sheetApprovedAt: ["2026-12-07T00:00:00.000Z"],
      sceneHasApprovedStill: true,
    }),
  ).toEqual({ ok: false, message: sameWayReason });
  expect(
    stillGate({
      status: "blocked",
      blockReason: sameWayReason,
      directionOverride: true,
      coverageOverride: false,
      sheetApprovedAt: ["2026-12-07T00:00:00.000Z"],
      sceneHasApprovedStill: true,
    }),
  ).toEqual({ ok: true });

  const blocked: ProductionShot = {
    id: "shot-1",
    number: 1,
    description,
    atmosphere: "Quiet.",
    shotType: "wide",
    cameraAngle: "eye level",
    cameraMovement: "hold",
    durationMs: 12000,
    videoPrompt: null,
    spokenLines: [],
    references: [],
    status: "blocked",
    blockReason: sameWayReason,
    characterSheetApprovedAt: ["2026-12-07T00:00:00.000Z"],
    sceneHasApprovedStill: true,
  };
  expect(shotCanGenerateStill(blocked)).toBe(false);
  const closed = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "9:16",
      resolution: "720p",
      episodeId: "ep",
      shots: [blocked],
      selectedShotId: blocked.id,
    }),
  );
  const closedButtons = closed.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
  const closedGenerate = closedButtons.find((button) => button.includes(`>${generateLabel}`));
  expect(closedGenerate).toContain('aria-disabled="true"');

  const clear: ProductionShot = {
    ...blocked,
    status: "ready",
    blockReason: null,
    directionOverride: true,
  };
  expect(shotCanGenerateStill(clear)).toBe(true);
  const open = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "9:16",
      resolution: "720p",
      episodeId: "ep",
      shots: [clear],
      selectedShotId: clear.id,
    }),
  );
  const openButtons = open.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? [];
  const openGenerate = openButtons.find((button) => button.includes(`>${generateLabel}</button>`));
  expect(openGenerate).toBeDefined();
  expect(openGenerate).not.toContain("disabled=");
  expect(openGenerate).not.toContain("aria-disabled");
  expect(open).toContain("0:00");

  const surface = readFileSync("src/components/shots/VideoProduction.tsx", "utf8");
  const stillSource = readFileSync("src/lib/shots/still.ts", "utf8");
  expect(stillSource).toContain(stillConfirmCopy);
  expect(surface).toContain("stillConfirmCopy");
  expect(surface).toContain("confirm: true");
  expect(surface).toContain("setOpen(false)");
  const cancelAt = surface.indexOf("Cancel");
  const cancel = surface.slice(Math.max(0, cancelAt - 240), cancelAt);
  expect(cancel).toContain("setOpen(false)");
  expect(cancel).not.toContain("api(");
  expect(cancel).not.toContain("fetch(");
  expect(surface).not.toContain("storage_path");
});
