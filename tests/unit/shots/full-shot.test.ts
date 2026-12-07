import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { ShotPlayer } from "../../../src/components/player/ShotPlayer";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import { grokVideoModel, type GrokJobPatch } from "../../../src/lib/grok/client";
import { enqueue, lipsyncRefusal } from "../../../src/lib/jobs/enqueue";
import type { GrokJob } from "../../../src/lib/jobs/grok-context";
import { spawnSubmit } from "../../../src/lib/jobs/spawn-submit";
import type { ShotSpeechLine } from "../../../src/lib/prompts/build";
import { startFromApprovedStill } from "../../../src/lib/shots/motion";
import type { ProductionShot } from "../../../src/lib/shots/production";
import { inspectorFooter, videoModelLabel } from "../../../src/lib/shots/production";
import { shotStillPayload } from "../../../src/lib/shots/still";
import {
  acceptMotionBeforeFullShotMessage,
  fullShotConfirmCopy,
  fullShotPayload,
  makeVideoMain,
  queueFullShot,
  shotCanGenerateFullShot,
} from "../../../src/lib/shots/video";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const description = "Sub-shot 1. Ada stands by the door.\nSub-shot 2. The letter is on the table.";
const soundCue = "A door slams off screen.";
const stillTakeId = "take-still";
const blockedFrameId = "frame-blocked";

function line(id: string, text: string, delivery: ShotSpeechLine["delivery"]): ShotSpeechLine {
  return {
    id,
    speaker: "Ada",
    text,
    delivery,
    speechNote: "",
    speechSample: "",
  };
}

function picture(): string {
  return shotStillPayload({
    description,
    durationMs: 12000,
    scene: "Office",
    props: ["Letter"],
    soundCue,
    cameraSide: "a",
    aspectRatio: "16:9",
    characters: [
      {
        name: "Ada",
        screenDirection: "left",
        lookTarget: null,
        files: [],
      },
    ],
  }).prompt;
}

function videoJob(prompt: string): GrokJob {
  return {
    id: "job-video",
    organizationId: "org-1",
    stage: "video",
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

function shot(
  status: ProductionShot["status"],
  motionApproved: boolean,
  stillTakePointer: string | null = stillTakeId,
): ProductionShot {
  return {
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
    status,
    stillTake: { id: stillTakeId, approved: true },
    motionTake: motionApproved ? { id: "take-motion", approved: true, stillTakeId: stillTakePointer } : null,
  };
}

test("a 12-second shot keeps the full duration, the video model, and drops a blocked frame", async () => {
  const payload = fullShotPayload({
    picturePrompt: `${picture()}\n${soundCue}`,
    soundCue,
    lines: [line("on", "Wait.", "on_camera"), line("vo", "I left.", "vo")],
    stillTakeId,
    durationMs: 12000,
    refs: [
      { id: "open", kind: "first_frame", assetFileId: "frame-open", blocked: false },
      { id: "shut", kind: "last_frame", assetFileId: blockedFrameId, blocked: true },
      { id: "extra", kind: "image", assetFileId: "extra-blocked", blocked: true },
    ],
  });
  const ranges = payload.prompt.split("\n").flatMap((row) => {
    const match = /^(\d+)-(\d+)\s/.exec(row);
    return match ? [{ start: Number(match[1]), end: Number(match[2]) }] : [];
  });

  expect(payload.durationMs).toBe(12000);
  expect(payload.modelId).toBe("grok-imagine-video-1.5");
  expect(payload.modelId).toBe(grokVideoModel);
  expect(payload.stillTakeId).toBe(stillTakeId);
  expect(payload.frameIds).toEqual(["frame-open"]);
  expect(payload.frameIds).not.toContain(blockedFrameId);
  expect(payload.frameIds).not.toContain("extra-blocked");
  expect(payload.prompt).toContain(startFromApprovedStill);
  expect(payload.prompt).toContain("Wait.");
  expect(payload.prompt).not.toContain("I left.");
  expect(payload.prompt).not.toContain(soundCue);
  expect(payload.prompt).not.toContain(blockedFrameId);
  expect(payload.prompt).not.toContain(stillTakeId);
  expect(ranges[ranges.length - 1]?.end).toBe(12);
  expect(ranges.every((range) => range.end <= 12)).toBe(true);

  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const records: GrokJobPatch[] = [];
  const inserted: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
    return Response.json({ data: [{ url: "https://cdn.example/clip.mp4" }] });
  }) as typeof fetch;

  await spawnSubmit("job-video", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret: "test-grok-key" }),
    fetchImpl,
    loadJob: async () => videoJob(payload.prompt),
    record: async (_job, patch) => {
      records.push(patch);
    },
    recordVideo: async () => {
      inserted.push("video");
      return true;
    },
  });

  expect(calls).toHaveLength(1);
  expect(calls[0]?.url.endsWith("/videos/generations")).toBe(true);
  expect(calls[0]?.url).not.toContain("lipsync");
  expect(calls[0]?.body.model).toBe("grok-imagine-video-1.5");
  expect(calls[0]?.body.prompt).toBe(payload.prompt);
  expect(JSON.stringify(calls[0]?.body)).not.toContain(blockedFrameId);
  expect(JSON.stringify(calls[0]?.body)).not.toContain(stillTakeId);
  expect(calls[0]?.body).not.toHaveProperty("frameIds");
  expect(calls[0]?.body.generate_audio).toBe(true);
  expect(records[0]?.model_id).toBe(grokVideoModel);
  expect(inserted).toEqual(["video"]);

  const insert = vi.fn(async () => undefined);
  const refused = await queueFullShot(
    { status: "still_approved", stillTake: { id: stillTakeId, approved: true } },
    { insert },
  );
  expect(refused).toEqual({ ok: false, message: acceptMotionBeforeFullShotMessage });
  expect(insert).not.toHaveBeenCalled();
  expect(shotCanGenerateFullShot(shot("still_approved", true))).toBe(false);

  const lipsync = await enqueue(
    { organizationId: "org-1", stage: "lipsync", shotId: "shot-1" },
    { insert },
  );
  expect(lipsync).toEqual({ ok: false, message: lipsyncRefusal });
  expect(lipsync).toEqual({ ok: false, message: "Grok has no lip-sync model." });
  expect(insert).not.toHaveBeenCalled();
  expect(inserted).toEqual(["video"]);
});

test("make main swaps the take and does not insert a job", () => {
  const insert = vi.fn(async () => undefined);
  const swapped = makeVideoMain(
    [
      { id: "older", main: false, failureReason: null },
      { id: "newer", main: true, failureReason: null },
    ],
    "older",
  );
  expect(swapped).toEqual({
    ok: true,
    status: "picture_ready",
    takes: [
      { id: "older", main: true, failureReason: null },
      { id: "newer", main: false, failureReason: null },
    ],
  });
  expect(makeVideoMain([{ id: "bad", main: false, failureReason: "hand" }], "bad")).toEqual({ ok: false });
  expect(insert).not.toHaveBeenCalled();

  const sql = readFileSync("supabase/migrations/20261207013000_full_shot_video.sql", "utf8");
  const make = sql.slice(sql.indexOf("make_shot_video_main"));
  const action = readFileSync("src/lib/shots/make-video-main.ts", "utf8");
  const route = readFileSync("src/app/api/shots/[shotId]/video/route.ts", "utf8");
  const spawn = readFileSync("src/lib/jobs/spawn-submit.ts", "utf8");
  const context = readFileSync("src/lib/jobs/grok-context.ts", "utf8");
  expect(sql).toContain("'video'");
  expect(sql).toContain("credit_charge");
  expect(sql).toContain("motion_not_accepted");
  expect(sql).toContain("source_still_path");
  expect(sql).not.toContain("ledger_hold");
  expect(make).not.toMatch(/insert into/i);
  expect(make).toContain("picture_ready");
  expect(make).toContain("take_failed");
  expect(action).toContain("make_shot_video_main");
  expect(action).not.toContain(".insert(");
  expect(action).not.toContain("enqueue");
  expect(route).toContain("confirm: z.literal(true)");
  expect(route).toContain("acceptMotionBeforeFullShotMessage");
  expect(route).toContain("assertGenerationAllowed");
  expect(route).toContain("enqueue_shot_video");
  expect(route.indexOf("assertGenerationAllowed")).toBeLessThan(route.indexOf("enqueue_shot_video"));
  expect(route.indexOf("acceptMotionBeforeFullShotMessage")).toBeLessThan(route.indexOf("enqueue_shot_video"));
  expect(route).not.toContain("ledger_hold");
  expect(route).not.toContain("grokVideo");
  expect(spawn).toContain("grokVideo");
  expect(spawn).toContain('job.stage === "video"');
  expect(spawn).toContain("recordShotVideo");
  expect(spawn).not.toContain("ledger_hold");
  expect(context).toContain('kind: "video"');
  expect(context).toContain("picture_ready");
});

test("the full shot stays closed until the motion test is accepted, and a main video shows Done", () => {
  expect(shotCanGenerateFullShot(shot("still_approved", false))).toBe(false);
  expect(shotCanGenerateFullShot(shot("motion_accepted", true, "other-still"))).toBe(false);
  expect(shotCanGenerateFullShot(shot("motion_accepted", true))).toBe(true);
  expect(inspectorFooter("720p")).toBe(`${videoModelLabel} · 720p`);
  expect(fullShotConfirmCopy).toBe("Generate the shot with Grok Imagine Video 1.5. xAI bills your Grok account.");
  expect(startFromApprovedStill).toBe("Start from the approved still.");

  const closed = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [shot("still_approved", false)],
      selectedShotId: "shot-1",
    }),
  );
  const closedButton = (closed.match(/<button\b[^>]*data-full-shot="[^"]*"[^>]*>[\s\S]*?<\/button>/g) ?? [])[0] ?? "";
  expect(closedButton).toContain('data-full-shot="blocked"');
  expect(closedButton).toContain("disabled=");
  expect(closed).toContain("Draft");
  expect(closed).not.toContain("<video");
  expect(closed).not.toContain("role=\"dialog\"");

  const readyShot = shot("motion_accepted", true);
  readyShot.hasVideoFile = true;
  readyShot.videoSrc = "/api/shots/shot-1/video";
  readyShot.videoTakes = [
    { id: "older", main: false, failureReason: null },
    { id: "newer", main: true, failureReason: null },
    { id: "bad", main: false, failureReason: "hand" },
  ];
  const ready = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [readyShot],
      selectedShotId: "shot-1",
    }),
  );
  const readyButton = (ready.match(/<button\b[^>]*data-full-shot="[^"]*"[^>]*>[\s\S]*?<\/button>/g) ?? [])[0] ?? "";
  expect(readyButton).toContain('data-full-shot="ready"');
  expect(readyButton).not.toContain("disabled=");
  expect(ready).toContain("Done");
  expect(ready).toContain("Grok Imagine Video 1.5 · 720p");
  expect(ready).toContain("Make main");
  expect(ready).toContain('data-video-take="older"');
  expect(ready).toContain('data-video-take="bad"');
  const bad = ready.slice(ready.indexOf('data-video-take="bad"'));
  expect(bad.slice(0, bad.indexOf('data-video-take="older"') === -1 ? bad.length : bad.indexOf('data-video-take="older"'))).not.toContain("Make main");
  expect(ready).toContain("<video");
  expect(ready).toContain('src="/api/shots/shot-1/video"');
  expect(ready).not.toContain("supabase.co");
  expect(ready).not.toContain("storage_path");

  const player = renderToStaticMarkup(createElement(ShotPlayer, { src: "/api/shots/shot-1/video" }));
  expect(player).toContain("<video");
  expect(player).not.toContain("supabase.co");

  const surface = readFileSync("src/components/shots/VideoProduction.tsx", "utf8");
  const playerSource = readFileSync("src/components/player/ShotPlayer.tsx", "utf8");
  const bar = readFileSync("src/components/studio/StudioTopBar.tsx", "utf8");
  expect(surface).toContain("fullShotConfirmCopy");
  expect(surface).toContain("/video");
  expect(surface).toContain("Make main");
  expect(surface).toContain("ShotPlayer");
  expect(surface).not.toContain("storage_path");
  expect(playerSource).toContain("<video");
  expect(playerSource).not.toContain("storage_path");
  expect(bar).toContain("videoModelLabel");
  expect(bar).not.toContain("models.video");
});
