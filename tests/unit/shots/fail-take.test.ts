import { existsSync, readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import type { ProductionShot } from "../../../src/lib/shots/production";
import {
  failTake,
  fullShotPayload,
  generateAgainFromFailedTake,
  makeVideoMain,
  takeFailureReasons,
  type FailTakeRecord,
} from "../../../src/lib/shots/video";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const stillPath = "org/project/episode/job-still/still.png";
const videoPath = "org/project/episode/job-video/video.mp4";
const stillId = "still-1";
const motionId = "motion-1";
const videoId = "video-1";

function fixture(main: boolean): FailTakeRecord[] {
  return [
    {
      id: stillId,
      kind: "still",
      approved: true,
      main: true,
      failureReason: null,
      storagePath: stillPath,
    },
    {
      id: motionId,
      kind: "motion",
      approved: true,
      main: true,
      failureReason: null,
      storagePath: "org/project/episode/job-motion/motion.mp4",
    },
    {
      id: videoId,
      kind: "video",
      approved: false,
      main,
      failureReason: null,
      storagePath: videoPath,
    },
  ];
}

test("each reason fails the video take, keeps the still, and blocks make main", () => {
  for (const reason of takeFailureReasons) {
    const failed = failTake(fixture(true), videoId, reason, "picture_ready");
    expect(failed.ok).toBe(true);
    if (!failed.ok) continue;
    const video = failed.takes.find((take) => take.id === videoId);
    const still = failed.takes.find((take) => take.id === stillId);
    expect(video).toMatchObject({
      failureReason: reason,
      main: false,
      storagePath: videoPath,
    });
    expect(still).toMatchObject({ approved: true, storagePath: stillPath, failureReason: null });
    expect(failed.status).toBe("motion_accepted");
    const main = makeVideoMain(
      failed.takes
        .filter((take) => take.kind === "video")
        .map((take) => ({ id: take.id, main: take.main, failureReason: take.failureReason })),
      videoId,
    );
    expect(main).toEqual({ ok: false });
    expect(video?.main).toBe(false);
  }

  const kept = failTake(fixture(false), videoId, "Mouth", "picture_ready");
  expect(kept).toEqual({ ok: false });
  expect(failTake(fixture(true), stillId, "Broken hand", "picture_ready")).toEqual({ ok: false });

  const withoutMotion = fixture(true).map((take) =>
    take.kind === "motion" ? { ...take, approved: false } : take,
  );
  const dropped = failTake(withoutMotion, videoId, "Merged body", "picture_ready");
  expect(dropped.ok).toBe(true);
  if (dropped.ok) {
    expect(dropped.status).toBe("still_approved");
    expect(dropped.takes.find((take) => take.id === stillId)?.approved).toBe(true);
  }

  const otherMain = [
    ...fixture(false),
    {
      id: "video-2",
      kind: "video" as const,
      approved: false,
      main: true,
      failureReason: null,
      storagePath: "org/project/episode/job-other/video.mp4",
    },
  ];
  const sibling = failTake(otherMain, videoId, "Wardrobe mismatch", "picture_ready");
  expect(sibling.ok).toBe(true);
  if (sibling.ok) {
    expect(sibling.status).toBe("picture_ready");
    expect(sibling.takes.find((take) => take.id === "video-2")?.main).toBe(true);
  }

  const sql = readFileSync("supabase/migrations/20261207020000_fail_shot_take.sql", "utf8");
  const makeSql = readFileSync("supabase/migrations/20261207013000_full_shot_video.sql", "utf8");
  const make = makeSql.slice(makeSql.indexOf("make_shot_video_main"));
  const route = readFileSync("src/app/api/shots/[shotId]/takes/[takeId]/fail/route.ts", "utf8");
  expect(sql).toContain("failure_reason");
  expect(sql).toContain("main = false");
  expect(sql).toContain("'Broken hand'");
  expect(sql).toContain("'Merged body'");
  expect(sql).toContain("'Wardrobe mismatch'");
  expect(sql).toContain("motion_accepted");
  expect(sql).toContain("still_approved");
  expect(sql).not.toMatch(/delete\s+from/i);
  expect(sql).not.toMatch(/set\s+approved/i);
  expect(sql).not.toContain("storage_path");
  expect(sql).not.toContain("ledger_hold");
  expect(sql).not.toContain("lipsync");
  expect(make.indexOf("take_failed")).toBeGreaterThan(-1);
  expect(make.indexOf("take_failed")).toBeLessThan(make.indexOf("update public.takes"));
  expect(route.indexOf("requireMember")).toBeLessThan(route.indexOf("request.json"));
  expect(route).toContain("z.strictObject");
  expect(route).toContain("z.enum(takeFailureReasons)");
  expect(route).toContain("Broken hand");
  expect(route).toContain("Merged body");
  expect(route).toContain("Wardrobe mismatch");
  expect(route).not.toContain("from \"../../../../../../../lib/shots/video\"");
  expect(route).toContain("fail_shot_take");
  expect(route).toContain("Check the text and try again.");
  expect(route).not.toContain("ledger_hold");
  expect(route).not.toContain("enqueue");
  expect(route).not.toContain("lipsync");
  expect(route).not.toContain("storage_path");
});

test("the next full shot starts from the approved still, not the failed take", () => {
  const payload = fullShotPayload({
    picturePrompt: "Ada stands by the door.",
    soundCue: null,
    lines: [],
    stillTakeId: stillId,
    durationMs: 8000,
    refs: [],
  });
  expect(payload.stillTakeId).toBe(stillId);
  expect(payload.stillTakeId).not.toBe(videoId);

  const context = readFileSync("src/lib/jobs/grok-context.ts", "utf8");
  const loader = context.slice(context.indexOf("async function loadFullShotPrompt"));
  const prompt = loader.slice(0, loader.indexOf("export async function recordShotMotion"));
  expect(prompt).toContain('eq("kind", "still")');
  expect(prompt).toContain('eq("approved", true)');
  expect(prompt).toContain("stillTakeId: stillId");
  expect(prompt).not.toContain('eq("kind", "video")');

  const again = generateAgainFromFailedTake({
    status: "motion_accepted",
    stillTake: { id: stillId, approved: true },
    motionTake: { id: motionId, approved: true, stillTakeId: stillId },
    videoTakes: [{ id: videoId, main: false, failureReason: "Broken hand" }],
  });
  expect(again).toBe(true);
  expect(
    generateAgainFromFailedTake({
      status: "motion_accepted",
      stillTake: { id: stillId, approved: true },
      motionTake: { id: motionId, approved: true, stillTakeId: stillId },
      videoTakes: [{ id: videoId, main: false, failureReason: null }],
    }),
  ).toBe(false);
  expect(fullShotPayload({
    picturePrompt: "Ada stands by the door.",
    soundCue: null,
    lines: [],
    stillTakeId: stillId,
    durationMs: 8000,
    refs: [],
  }).stillTakeId).not.toBe(videoId);
});

function productionShot(video: { id: string; main: boolean; failureReason: string | null }): ProductionShot {
  return {
    id: "shot-1",
    number: 1,
    description: "Sub-shot 1. Ada stands by the door.",
    atmosphere: "Quiet.",
    shotType: "wide",
    cameraAngle: "eye level",
    cameraMovement: "hold",
    durationMs: 8000,
    videoPrompt: null,
    spokenLines: [],
    references: [],
    status: "motion_accepted",
    stillTake: { id: stillId, approved: true },
    motionTake: { id: motionId, approved: true, stillTakeId: stillId },
    videoTakes: [video],
  };
}

function buttonNames(markup: string): string[] {
  return (markup.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).map((button) =>
    button.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
  );
}

test("the inspector offers the three reasons and no hand edit", () => {
  const open = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "episode-1",
      shots: [productionShot({ id: videoId, main: true, failureReason: null })],
      selectedShotId: "shot-1",
    }),
  );
  const names = buttonNames(open);
  expect(names).toEqual(expect.arrayContaining([...takeFailureReasons]));
  expect(names).not.toContain("Fix the hand");
  expect(names.some((name) => /mouth|lip-sync|lipsync|inpaint/i.test(name))).toBe(false);
  expect(open).not.toContain("Fix the hand");

  const failed = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "episode-1",
      shots: [productionShot({ id: videoId, main: false, failureReason: "Merged body" })],
      selectedShotId: "shot-1",
    }),
  );
  const failedNames = buttonNames(failed);
  expect(failed).toContain("text-danger");
  expect(failed).toContain("Merged body");
  expect(failedNames).not.toContain("Make main");
  expect(failedNames).not.toContain("Fix the hand");
  expect(failedNames).not.toContain("Broken hand");
  expect(failed).toContain("Generate again");
  expect(failed).toContain(`data-generate-again-still="${stillId}"`);
  expect(failed).not.toContain(`data-generate-again-still="${videoId}"`);
  expect(failed).not.toContain("role=\"dialog\"");
  expect(failed).not.toContain("xAI bills your Grok account.");

  const surface = readFileSync("src/components/shots/VideoProduction.tsx", "utf8");
  const again = surface.slice(surface.indexOf("function GenerateAgain"));
  const confirm = again.slice(again.indexOf("async function confirmAgain"), again.indexOf("return ("));
  expect(confirm).toContain("JSON.stringify({ confirm: true })");
  expect(confirm).toContain("`/api/shots/${shotId}/video`");
  expect(confirm).not.toContain("stillTakeId");
  expect(confirm).not.toContain("ledger_hold");
  expect(surface).not.toContain("Fix the hand");
  expect(surface).not.toContain("lipsync");
  expect(surface).not.toContain("inpaint");
  expect(existsSync("src/app/api/shots/[shotId]/takes/[takeId]/inpaint/route.ts")).toBe(false);
});
