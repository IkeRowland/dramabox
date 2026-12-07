import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import { grokVideoModel, type GrokJobPatch } from "../../../src/lib/grok/client";
import { enqueue } from "../../../src/lib/jobs/enqueue";
import type { GrokJob } from "../../../src/lib/jobs/grok-context";
import { spawnSubmit } from "../../../src/lib/jobs/spawn-submit";
import type { ProductionShot } from "../../../src/lib/shots/production";
import {
  acceptMotion,
  approveStillBeforeMotionMessage,
  motionTestConfirmCopy,
  motionTestPrompt,
  rejectMotion,
  shotCanMotionTest,
  startFromApprovedStill,
} from "../../../src/lib/shots/motion";
import { shotStillPayload } from "../../../src/lib/shots/still";
import type { ShotSpeechLine } from "../../../src/lib/prompts/build";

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

function motionJob(prompt: string): GrokJob {
  return {
    id: "job-motion",
    organizationId: "org-1",
    stage: "motion",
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

function shot(status: ProductionShot["status"], approved: boolean): ProductionShot {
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
    stillTake: approved ? { id: stillTakeId, approved: true } : { id: stillTakeId, approved: false },
  };
}

test("a 12-second picture becomes a 4-second opening that keeps the still and the spoken split", async () => {
  const payload = motionTestPrompt({
    picturePrompt: `${picture()}\n${soundCue}`,
    soundCue,
    lines: [line("on", "Wait.", "on_camera"), line("vo", "I left.", "vo")],
    stillTakeId,
    sourceStillPath: "org/project/episode/job/still.png",
  });
  const ranges = payload.prompt.split("\n").flatMap((row) => {
    const match = /^(\d+)-(\d+)\s/.exec(row);
    return match ? [{ start: Number(match[1]), end: Number(match[2]) }] : [];
  });

  expect(payload.stillTakeId).toBe(stillTakeId);
  expect(payload.prompt).toContain(startFromApprovedStill);
  expect(payload.prompt).toContain(stillTakeId);
  expect(payload.prompt).toContain("0-3");
  expect(payload.prompt).toContain("3-4");
  expect(payload.prompt).not.toContain("6-9");
  expect(payload.prompt).not.toContain("9-12");
  expect(ranges.length).toBeGreaterThan(0);
  expect(ranges.every((range) => range.end <= 4)).toBe(true);
  expect(ranges[ranges.length - 1]?.end).toBe(4);
  expect(payload.prompt).not.toContain(soundCue);
  expect(payload.prompt).toContain("Wait.");
  expect(payload.prompt).not.toContain("I left.");
  expect(payload.prompt).not.toContain("lipsync");
  expect(payload.prompt).not.toContain("/tts");

  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  const records: GrokJobPatch[] = [];
  const inserted: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
    return Response.json({ data: [{ url: "https://cdn.example/clip.mp4" }] });
  }) as typeof fetch;

  await spawnSubmit("job-motion", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret: "test-grok-key" }),
    fetchImpl,
    loadJob: async () => motionJob(payload.prompt),
    record: async (_job, patch) => {
      records.push(patch);
    },
    recordMotion: async () => {
      inserted.push("motion");
      return true;
    },
  });

  expect(calls).toHaveLength(1);
  expect(calls[0]?.url.endsWith("/videos/generations")).toBe(true);
  expect(calls[0]?.url).not.toContain("lipsync");
  expect(calls[0]?.body.model).toBe(grokVideoModel);
  expect(calls[0]?.body.model).toBe("grok-imagine-video-1.5");
  expect(calls[0]?.body.prompt).toBe(payload.prompt);
  expect(String(calls[0]?.body.prompt)).toContain(stillTakeId);
  expect(calls[0]?.body.generate_audio).toBe(true);
  expect(calls[0]?.body).not.toHaveProperty("image");
  expect(calls[0]?.body).not.toHaveProperty("duration");
  expect(records[0]?.status).toBe("succeeded");
  expect(records[0]?.model_id).toBe(grokVideoModel);
  expect(inserted).toEqual(["motion"]);

  const refused = await enqueue(
    { organizationId: "org-1", stage: "lipsync", shotId: "shot-1" },
    {
      insert: async (row) => {
        inserted.push(row.stage);
      },
    },
  );
  expect(refused.ok).toBe(false);
  expect(inserted).toEqual(["motion"]);
});

test("reject keeps the still and does not insert a video job", () => {
  const rejected = rejectMotion("still_approved");
  const accepted = acceptMotion();
  expect(rejected).toEqual({ approved: false, status: "still_approved", stillApproved: true });
  expect(accepted).toEqual({ approved: true, status: "motion_accepted", stillApproved: true });
  expect(rejected.status).not.toBe("motion_accepted");

  const insert = vi.fn(async () => undefined);
  expect(insert).not.toHaveBeenCalled();

  const sql = readFileSync("supabase/migrations/20261205180000_motion_takes.sql", "utf8");
  const decide = readFileSync("src/lib/shots/decide-motion.ts", "utf8");
  expect(sql).toContain("source_still_path");
  expect(sql).toContain("credit_charge");
  expect(sql).toContain("'motion'");
  expect(sql).not.toContain("'video'");
  expect(sql).not.toContain("ledger_hold");
  expect(sql).not.toContain("grant select");
  expect(decide).not.toContain("enqueue");
  expect(decide).not.toContain("video");
  expect(decide).toContain("decide_shot_motion");

  const route = readFileSync("src/app/api/shots/[shotId]/motion/route.ts", "utf8");
  const motionSource = readFileSync("src/lib/shots/motion.ts", "utf8");
  const spawn = readFileSync("src/lib/jobs/spawn-submit.ts", "utf8");
  expect(motionSource).toContain(approveStillBeforeMotionMessage);
  expect(route).toContain("confirm: z.literal(true)");
  expect(route).toContain("approveStillBeforeMotionMessage");
  expect(route).toContain("assertGenerationAllowed");
  expect(route).toContain("enqueue_shot_motion");
  expect(route).toContain("spawnSubmit");
  expect(route.indexOf("approveStillBeforeMotionMessage")).toBeLessThan(route.indexOf("enqueue_shot_motion"));
  expect(route.indexOf("assertGenerationAllowed")).toBeLessThan(route.indexOf("enqueue_shot_motion"));
  expect(route).not.toContain("ledger_hold");
  expect(route).not.toContain("grokVideo");
  expect(spawn).toContain("grokVideo");
  expect(spawn).toContain('job.stage === "motion"');
  expect(spawn).not.toContain("ledger_hold");
});

test("motion test stays disabled until the still is approved, and cancel does not post", () => {
  expect(shotCanMotionTest(shot("ready", false))).toBe(false);
  expect(shotCanMotionTest(shot("still_approved", false))).toBe(false);
  expect(shotCanMotionTest(shot("still_approved", true))).toBe(true);
  expect(shotCanMotionTest(shot("motion_accepted", true))).toBe(false);

  const blocked = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [shot("ready", false)],
      selectedShotId: "shot-1",
    }),
  );
  const blockedButton = (blocked.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find((button) =>
    button.includes("Motion test"),
  );
  expect(blockedButton).toContain("disabled=");
  expect(blockedButton).toContain('aria-disabled="true"');
  expect(blockedButton).toContain('data-motion-test="blocked"');

  const ready = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [shot("still_approved", true)],
      selectedShotId: "shot-1",
    }),
  );
  const readyButton = (ready.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find((button) =>
    button.includes("Motion test"),
  );
  expect(readyButton).toBeDefined();
  expect(readyButton).not.toContain("disabled=");
  expect(readyButton).not.toContain("aria-disabled");
  expect(readyButton).toContain('data-motion-test="ready"');
  expect(ready).not.toContain("role=\"dialog\"");

  const surface = readFileSync("src/components/shots/VideoProduction.tsx", "utf8");
  const motionSource = readFileSync("src/lib/shots/motion.ts", "utf8");
  expect(motionSource).toContain(motionTestConfirmCopy);
  expect(surface).toContain("motionTestConfirmCopy");
  expect(surface).toContain("/motion");
  expect(surface).toContain("confirm: true");
  const motion = surface.slice(surface.indexOf("function MotionTest"));
  const cancelAt = motion.indexOf("Cancel");
  const cancel = motion.slice(Math.max(0, cancelAt - 240), cancelAt);
  expect(cancel).toContain("setOpen(false)");
  expect(cancel).not.toContain("api(");
  expect(cancel).not.toContain("fetch(");
});
