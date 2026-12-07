import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));

import { MergeExport } from "../../../src/components/merge/MergeExport";
import { FilmPlayer } from "../../../src/components/player/FilmPlayer";
import { filmArguments, gradeScale, loudnormTarget } from "../../../src/lib/merge/ffmpeg";
import {
  planMerge,
  plannedSourcePaths,
  readStoredMergeShotIds,
  storedMergeShotIds,
  type MergeCandidate,
} from "../../../src/lib/merge/plan";
import { matchedLoudnessLabel, matchedPictureLabel, retryMergeLabel } from "../../../src/lib/merge/surface";

function shot(
  id: string,
  number: number,
  status: string,
  storagePath: string | null,
  videoJobStatus: string | null,
): MergeCandidate {
  return { id, number, status, storagePath, videoJobStatus };
}

function hasDisabledAttribute(tag: string): boolean {
  const withoutClass = tag.replace(/class="[^"]*"/g, "");
  return /\sdisabled(?:=|\s|>)/.test(withoutClass);
}

test("one loudnorm and the same scale, and retry keeps the source paths", () => {
  const shots = [
    shot("shot-02", 2, "picture_ready", "org/02.mp4", "succeeded"),
    shot("shot-01", 1, "picture_ready", "org/01.mp4", "succeeded"),
  ];
  const first = planMerge(shots, ["shot-02", "shot-01"]);
  expect(first.ok).toBe(true);
  if (!first.ok) return;
  const before = plannedSourcePaths(shots, first.shotIds);
  const stored = storedMergeShotIds(first.shotIds);
  const second = planMerge(shots, readStoredMergeShotIds(stored));
  expect(second.ok).toBe(true);
  if (!second.ok) return;
  const after = plannedSourcePaths(shots, second.shotIds);
  expect(after).toEqual(before);
  expect(after).toEqual(["org/01.mp4", "org/02.mp4"]);

  const scale = gradeScale(1280, 720);
  const outputPath = "org/project/episode/films/job/film.mp4";
  const args = filmArguments({
    inputs: before,
    width: 1280,
    height: 720,
    outputPath,
  });
  const filter = args[args.indexOf("-filter_complex") + 1] ?? "";
  expect(filter.split(loudnormTarget).length - 1).toBe(1);
  expect(loudnormTarget).toBe("loudnorm=I=-16:TP=-1.5:LRA=11");
  expect(filter.split(scale).length - 1).toBe(before.length);
  expect(filter).not.toContain("lut");
  expect(args).not.toContain("-an");
  for (const path of before) {
    expect(args[args.indexOf(path) - 1]).toBe("-i");
    expect(args.filter((item) => item === path)).toEqual([path]);
    expect(filter).not.toContain(path);
  }
  expect(args.at(-1)).toBe(outputPath);
  expect(before).not.toContain(outputPath);

  const runner = readFileSync("src/lib/merge/run.ts", "utf8");
  expect(runner).not.toContain("grokVideo");
  expect(runner).not.toContain("grok/client");
  expect(runner).not.toContain("ledger_hold");
  expect(runner).toContain(".download(");
});

test("a finished film names the match and a failed film shows the reason", () => {
  const html = renderToStaticMarkup(
    createElement(MergeExport, {
      episodeId: "episode-1",
      films: [
        {
          id: "merge-1",
          posterUrl: null,
          durationMs: 4000,
          succeeded: true,
          playable: true,
          failureReason: null,
          shotIds: ["11111111-1111-4111-8111-111111111111"],
        },
        {
          id: "job-1",
          posterUrl: null,
          durationMs: 4000,
          succeeded: false,
          playable: false,
          failureReason: "The film could not be stitched.",
          shotIds: ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"],
        },
      ],
    }),
  );

  expect(html).toContain("4s");
  expect(html).toContain(matchedPictureLabel);
  expect(html).toContain(matchedLoudnessLabel);
  expect(html).toContain("The film could not be stitched.");
  expect(html).toContain(retryMergeLabel);
  expect(html).toContain('data-action="download-film"');
  expect(html).toContain("/api/episodes/episode-1/films/merge-1?download=1");
  expect(html).not.toContain("ShotPlayer");
  expect(html).not.toContain("storage_path");

  const play = html.match(/<button[^>]*data-action="play-film"[^>]*>/g) ?? [];
  expect(play).toHaveLength(2);
  expect(hasDisabledAttribute(play[0] ?? "")).toBe(false);
  expect(hasDisabledAttribute(play[1] ?? "")).toBe(true);
  const retry = html.match(/<button[^>]*data-action="retry-merge"[^>]*>/g) ?? [];
  expect(retry).toHaveLength(1);
  expect(hasDisabledAttribute(retry[0] ?? "")).toBe(false);

  const player = renderToStaticMarkup(createElement(FilmPlayer, { src: "/api/episodes/episode-1/films/merge-1" }));
  expect(player).toContain("<video");
  expect(player).toContain("controls");
  expect(player).toContain('src="/api/episodes/episode-1/films/merge-1"');

  const surface = readFileSync("src/components/merge/MergeExport.tsx", "utf8");
  expect(surface).toContain("FilmPlayer");
  expect(surface).not.toContain("ShotPlayer");
  const drawer = readFileSync("src/components/studio/TasksDrawer.tsx", "utf8");
  expect(drawer).toContain("failureReason");
  const route = readFileSync("src/app/api/episodes/[episodeId]/merge/route.ts", "utf8");
  expect(route).toContain("credit_charge: 0");
  expect(route).toContain("storedMergeShotIds");
  expect(route).not.toContain("ledger_hold");
  expect(route).not.toContain("grokVideo");
});
