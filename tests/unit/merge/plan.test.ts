import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { filmArguments, mergeFrameSize } from "../../../src/lib/merge/ffmpeg";
import {
  acceptMergeResponse,
  filmStoragePaths,
  shotEligible,
  startMerge,
  type MergeCandidate,
} from "../../../src/lib/merge/plan";

function shot(
  id: string,
  number: number,
  status: string,
  storagePath: string | null,
  videoJobStatus: string | null,
): MergeCandidate {
  return { id, number, status, storagePath, videoJobStatus };
}

test("eligible shots are ordered 01 then 02", () => {
  const shots = [
    shot("shot-02", 2, "picture_ready", "org/02.mp4", "succeeded"),
    shot("shot-01", 1, "picture_ready", "org/01.mp4", "succeeded"),
  ];
  const inserted: string[][] = [];
  const result = startMerge({
    shots,
    selectedIds: ["shot-02", "shot-01"],
    insert: (ids) => {
      inserted.push([...ids]);
    },
  });

  expect(result).toEqual({ ok: true, shotIds: ["shot-01", "shot-02"] });
  expect(inserted).toEqual([["shot-01", "shot-02"]]);
  expect(result.ok ? result.shotIds.map((id) => String(shots.find((item) => item.id === id)?.number).padStart(2, "0")) : []).toEqual([
    "01",
    "02",
  ]);
});

test("a blocked shot is not eligible", () => {
  expect(shotEligible(shot("shot-02", 2, "blocked", "org/02.mp4", "succeeded"))).toBe(false);
  expect(shotEligible(shot("shot-01", 1, "picture_ready", "org/01.mp4", "succeeded"))).toBe(true);
  const inserted: string[][] = [];
  const result = startMerge({
    shots: [shot("shot-02", 2, "blocked", "org/02.mp4", "succeeded")],
    selectedIds: ["shot-02"],
    insert: (ids) => {
      inserted.push([...ids]);
    },
  });
  expect(result.ok).toBe(false);
  expect(inserted).toEqual([]);
});

test("a missing file names shot 02 and does not insert", () => {
  const inserted: string[][] = [];
  const result = startMerge({
    shots: [
      shot("shot-01", 1, "picture_ready", "org/01.mp4", "succeeded"),
      shot("shot-02", 2, "picture_ready", " ", "failed"),
    ],
    selectedIds: ["shot-01", "shot-02"],
    insert: (ids) => {
      inserted.push([...ids]);
    },
  });

  expect(result).toEqual({ ok: false, status: 409, message: "Shot 02 has no file." });
  expect(inserted).toEqual([]);
});

test("a recoverable video names the shot and does not insert", () => {
  const inserted: string[][] = [];
  const result = startMerge({
    shots: [shot("shot-02", 2, "picture_ready", null, "recoverable")],
    selectedIds: ["shot-02"],
    insert: (ids) => {
      inserted.push([...ids]);
    },
  });

  expect(result).toEqual({ ok: false, status: 409, message: "Shot 02 can be recovered." });
  expect(inserted).toEqual([]);
});

test("the response returns 202 while the runner is still pending", () => {
  let finished = false;
  let resolveRun: () => void = () => undefined;
  const response = acceptMergeResponse({
    jobId: "job-1",
    run: () =>
      new Promise<void>((resolve) => {
        resolveRun = () => {
          finished = true;
          resolve();
        };
      }),
  });

  expect(response).toEqual({ status: 202, body: { jobId: "job-1" } });
  expect(finished).toBe(false);
  resolveRun();
  expect(finished).toBe(true);
});

test("the stitch scales to one frame and keeps paths out of the filter", () => {
  expect(mergeFrameSize("720p", "16:9")).toEqual({ width: 1280, height: 720 });
  expect(mergeFrameSize("", "9:16")).toEqual({ width: 720, height: 1280 });
  expect(mergeFrameSize("480p", "16:9")).toEqual({ width: 854, height: 480 });
  expect(
    filmStoragePaths({
      organizationId: "org",
      projectId: "project",
      episodeId: "episode",
      jobId: "job",
    }),
  ).toEqual({
    film: "org/project/episode/films/job/film.mp4",
    poster: "org/project/episode/films/job/poster.jpg",
  });

  const clip = "C:\\clips\\shot 02.mp4";
  const args = filmArguments({
    inputs: [clip],
    width: 1280,
    height: 720,
    outputPath: "C:\\out\\film.mp4",
  });
  expect(Array.isArray(args)).toBe(true);
  expect(args[args.indexOf("-i") + 1]).toBe(clip);
  const filter = args[args.indexOf("-filter_complex") + 1] ?? "";
  expect(filter).toContain("scale=1280:720");
  expect(filter).not.toContain(clip);

  const ffmpeg = readFileSync("src/lib/merge/ffmpeg.ts", "utf8");
  expect(ffmpeg).toContain("shell: false");
  expect(ffmpeg).not.toContain("shell: true");
  expect(ffmpeg).not.toContain("exec(");
  expect(ffmpeg).not.toContain("execSync");
});

test("the merge route plans before it inserts and returns before ffmpeg", () => {
  const route = readFileSync("src/app/api/episodes/[episodeId]/merge/route.ts", "utf8");
  const planAt = route.indexOf("planMerge(");
  const insertAt = route.indexOf(".insert(");
  expect(planAt).toBeGreaterThan(-1);
  expect(insertAt).toBeGreaterThan(planAt);
  expect(route).toContain('stage: "merge"');
  expect(route).toContain("credit_charge: 0");
  expect(route).toContain("amount_usd: null");
  expect(route).toContain("acceptMergeResponse");
  expect(route).not.toContain("await runMergeJob");
  expect(route).not.toContain("ledger_hold");
  expect(route).not.toContain("api.x.ai");
  expect(route).not.toContain("muapi");
});
