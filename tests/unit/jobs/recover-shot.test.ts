import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import { grokImageModel, grokVideoModel, type GrokJobPatch } from "../../../src/lib/grok/client";
import { bytesFromStoredOutput, recoverStoredShot, type RecoveredShotTake } from "../../../src/lib/jobs/grok-context";
import type { GrokJob } from "../../../src/lib/jobs/grok-context";
import { spawnSubmit } from "../../../src/lib/jobs/spawn-submit";
import { fullShotConfirmCopy } from "../../../src/lib/shots/video";
import { generateAgainLabel, retryShotIds, type ProductionShot } from "../../../src/lib/shots/production";
import { recoverRewriteLabel } from "../../../src/lib/script/column";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const savedOutput = "aGVsbG8=";

function clipJob(stage: "still" | "motion" | "video", assetId: string | null = null): GrokJob {
  return {
    id: `job-${stage}`,
    organizationId: "org-1",
    stage,
    episodeId: "episode-1",
    extractKind: null,
    visualStyleId: null,
    stylePart: null,
    prompt: "Ada opens the door.",
    ownerImageRoles: [],
    assetId,
    shotId: assetId === null ? "shot-1" : null,
    projectId: "project-1",
  };
}

function providerFetch(fetches: { count: number }): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    fetches.count += 1;
    const url = String(input);
    if (url.includes("/videos/generations")) {
      return Response.json({ data: [{ b64_json: savedOutput }] });
    }
    if (url.includes("/images/generations")) {
      return Response.json({ data: [{ b64_json: savedOutput }] });
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;
}

test("a succeeded clip whose upload fails stays recoverable and recover copies it once", async () => {
  const fetches = { count: 0 };
  const fetchImpl = providerFetch(fetches);
  const records: GrokJobPatch[] = [];
  const takes: RecoveredShotTake[] = [];

  await spawnSubmit("job-video", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret: "test-grok-key" }),
    fetchImpl,
    loadJob: async () => clipJob("video"),
    record: async (_job, patch) => {
      records.push(patch);
    },
    recordVideo: async () => false,
  });

  expect(fetches.count).toBe(1);
  expect(records[0]?.status).toBe("succeeded");
  expect(records[0]?.model_id).toBe(grokVideoModel);
  const lost = records.at(-1);
  expect(lost?.status).toBe("recoverable");
  expect(lost?.output_text).toBe(savedOutput);
  expect(lost?.failure_reason).toBeNull();
  expect(takes).toEqual([]);

  const uploads: Array<{ path: string; bytes: Uint8Array; contentType: string }> = [];
  const copied = await recoverStoredShot(
    {
      stage: "video",
      outputText: lost?.output_text ?? "",
      organizationId: "org-1",
      projectId: "project-1",
      episodeId: "episode-1",
      shotId: "shot-1",
      jobId: "job-video",
      sourceStillPath: "org-1/project-1/episode-1/still-job/still.png",
      hasMainVideo: false,
    },
    {
      fetchImpl,
      upload: async (path, bytes, contentType) => {
        uploads.push({ path, bytes, contentType });
        return true;
      },
      insertTake: async (take) => {
        takes.push(take);
        return true;
      },
    },
  );

  expect(copied).toBe(true);
  expect(fetches.count).toBe(1);
  expect(uploads).toHaveLength(1);
  expect(Buffer.from(uploads[0]?.bytes ?? []).toString()).toBe("hello");
  expect(uploads[0]?.path).toBe("org-1/project-1/episode-1/job-video/video.mp4");
  expect(uploads[0]?.contentType).toBe("video/mp4");
  expect(takes).toEqual([
    {
      shot_id: "shot-1",
      organization_id: "org-1",
      job_id: "job-video",
      kind: "video",
      storage_path: "org-1/project-1/episode-1/job-video/video.mp4",
      source_still_path: "org-1/project-1/episode-1/still-job/still.png",
      approved: false,
      main: true,
      failure_reason: null,
    },
  ]);

  const blocked = await bytesFromStoredOutput("https://api.x.ai/v1/videos/generations", fetchImpl);
  expect(blocked).toBeNull();
  expect(fetches.count).toBe(1);
});

test("a lost shot still or motion stays recoverable without a second provider call", async () => {
  for (const stage of ["still", "motion"] as const) {
    const fetches = { count: 0 };
    const records: GrokJobPatch[] = [];
    await spawnSubmit(`job-${stage}`, "org-1", {
      assertAllowed: async () => ({ ok: true }),
      openKey: async () => ({ ok: true, secret: "test-grok-key" }),
      fetchImpl: providerFetch(fetches),
      loadJob: async () => clipJob(stage),
      record: async (_job, patch) => {
        records.push(patch);
      },
      recordShotStill: async () => false,
      recordMotion: async () => false,
    });
    expect(fetches.count).toBe(1);
    expect(records.at(-1)?.status).toBe("recoverable");
    expect(records.at(-1)?.output_text).toBe(savedOutput);
    if (stage === "still") expect(records[0]?.model_id).toBe(grokImageModel);
    if (stage === "motion") expect(records[0]?.model_id).toBe(grokVideoModel);
  }
});

test("an asset still whose upload fails stays failed and drops the output", async () => {
  const records: GrokJobPatch[] = [];
  await spawnSubmit("job-still", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret: "test-grok-key" }),
    fetchImpl: providerFetch({ count: 0 }),
    loadJob: async () => clipJob("still", "asset-1"),
    record: async (_job, patch) => {
      records.push(patch);
    },
    recordStill: async () => false,
  });
  expect(records.at(-1)?.status).toBe("failed");
  expect(records.at(-1)?.output_text).toBeNull();
});

test("a shot with a main take is absent from the retry list", () => {
  const ids = retryShotIds([
    { id: "again", latestVideoStatus: "failed", videoTakes: [] },
    { id: "main", latestVideoStatus: "failed", videoTakes: [{ main: true }] },
    { id: "running", latestVideoStatus: "running", videoTakes: [] },
  ]);
  expect(ids).toEqual(["again"]);
  expect(ids).not.toContain("main");
});

function shot(partial: Partial<ProductionShot>): ProductionShot {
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
    ...partial,
  };
}

test("generate again is on a failed video and hidden when a main take exists", () => {
  const failed = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "episode-1",
      shots: [shot({ latestVideoStatus: "failed", videoTakes: [] })],
      selectedShotId: "shot-1",
    }),
  );
  expect(failed).toContain(generateAgainLabel);
  expect(failed).not.toContain(fullShotConfirmCopy);

  const done = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "episode-1",
      shots: [
        shot({
          latestVideoStatus: "failed",
          videoTakes: [{ id: "take-main", main: true, failureReason: null }],
          hasVideoFile: true,
        }),
      ],
      selectedShotId: "shot-1",
    }),
  );
  expect(done).not.toContain(generateAgainLabel);

  const surface = readFileSync("src/components/shots/VideoProduction.tsx", "utf8");
  expect(surface).toContain("fullShotConfirmCopy");
  expect(surface).toContain("generateAgainLabel");
  expect(surface).toContain("`/api/shots/${shotId}/video`");
  expect(surface).toContain("confirm: true");

  const drawer = readFileSync("src/components/studio/TasksDrawer.tsx", "utf8");
  expect(drawer).toContain('job.stage === "still"');
  expect(drawer).toContain('job.stage === "motion"');
  expect(drawer).toContain('job.stage === "video"');
  expect(drawer).toContain("recoverRewriteLabel");
  expect(recoverRewriteLabel).toBe("Recover");
  expect(drawer).not.toContain("fullShotConfirmCopy");
  expect(drawer).not.toContain("xAI bills");

  const route = readFileSync("src/app/api/jobs/[jobId]/recover/route.ts", "utf8");
  expect(route).toContain('row.stage === "still"');
  expect(route).toContain('row.stage === "motion"');
  expect(route).toContain('row.stage === "video"');
  expect(route).toContain("recoverPictureJob");
  expect(route).toContain("status: 202");
  expect(route).not.toContain("ledger_hold");
  expect(route).not.toContain("grokVideo");
  expect(route).not.toContain("grokImage");
  expect(route).not.toContain("api.x.ai");
  expect(route).not.toContain("lipsync");
});
