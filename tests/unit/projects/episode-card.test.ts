import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  addEpisodeLabel,
  durationFromTargetSeconds,
  durationLine,
  episodeCardStatus,
  episodeResolutions,
  mergeExists,
  mergeLine,
  nextEpisodePosition,
  positionLabel,
  readTargetSeconds,
  resolutionLabel,
  scriptLine,
  setEpisodeResolutionSchema,
} from "../../../src/lib/projects/episode-card";

test("episode status words follow the episode row", () => {
  expect(episodeCardStatus("draft")).toBe("not-started");
  expect(episodeCardStatus("locked")).toBe("in-progress");
  expect(episodeCardStatus("done")).toBe("completed");
});

test("script, merge, and duration lines follow stored values", () => {
  expect(scriptLine("")).toBe("No script yet");
  expect(scriptLine("   ")).toBe("No script yet");
  expect(scriptLine("INT. PLATFORM")).toBe("Script ready");
  expect(mergeLine(false)).toBe("Not merged");
  expect(mergeLine(true)).toBe("Film merged");
  expect(durationLine(null)).toBe("—");
  expect(durationLine(undefined)).toBe("—");
  expect(durationLine("  ")).toBe("—");
  expect(durationLine("24m")).toBe("24m");
  expect(readTargetSeconds(null)).toBeNull();
  expect(readTargetSeconds(0)).toBeNull();
  expect(readTargetSeconds(90)).toBe(90);
  expect(durationFromTargetSeconds(null)).toBeNull();
  expect(durationFromTargetSeconds(90)).toBe("90s");
  expect(durationLine(durationFromTargetSeconds(null))).toBe("—");
  expect(durationLine(durationFromTargetSeconds(90))).toBe("90s");
});

test("a merge exists only when a merge job succeeded", () => {
  expect(mergeExists(null)).toBe(false);
  expect(mergeExists([{ stage: "merge", status: "queued" }])).toBe(false);
  expect(mergeExists([{ stage: "rewrite", status: "succeeded" }])).toBe(false);
  expect(mergeExists([{ stage: "merge", status: "succeeded" }])).toBe(true);
});

test("position and add-episode labels use the next episode number", () => {
  expect(positionLabel(1)).toBe("01");
  expect(positionLabel(12)).toBe("12");
  expect(nextEpisodePosition([])).toBe(1);
  expect(nextEpisodePosition([1, 2])).toBe(3);
  expect(addEpisodeLabel(3)).toBe("Add episode 3");
  expect(resolutionLabel("")).toBe("720p");
  expect(resolutionLabel("480p")).toBe("480p");
});

test("resolution updates accept an episode resolution and reject aspect ratio", () => {
  expect(episodeResolutions).toEqual(["480p", "720p"]);
  const parsed = setEpisodeResolutionSchema.safeParse({
    episodeId: "00000000-0000-4000-8000-000000000001",
    resolution: "480p",
  });
  expect(parsed.success).toBe(true);

  const aspect = setEpisodeResolutionSchema.safeParse({
    episodeId: "00000000-0000-4000-8000-000000000001",
    resolution: "720p",
    aspect_ratio: "9:16",
  });
  expect(aspect.success).toBe(false);

  const unknown = setEpisodeResolutionSchema.safeParse({
    episodeId: "00000000-0000-4000-8000-000000000001",
    resolution: "1080p",
  });
  expect(unknown.success).toBe(false);
});

test("the resolution migration writes episodes.resolution only", () => {
  const sql = readFileSync(
    "supabase/migrations/20261201160000_set_episode_resolution.sql",
    "utf8",
  );
  expect(sql).toContain("update public.episodes");
  expect(sql).toContain("set resolution = requested");
  expect(sql).not.toContain("aspect_ratio");
  expect(sql).not.toContain("update public.projects");

  const action = readFileSync(
    "src/app/(studio)/(chrome)/projects/[projectId]/set-episode-resolution.ts",
    "utf8",
  );
  expect(action).toContain("set_episode_resolution");
  expect(action).not.toContain("aspect_ratio");
  expect(action).not.toContain("aspectRatio");
});

test("the project page keeps the English episode chrome", () => {
  const files = [
    "src/components/projects/ProjectSummaryBar.tsx",
    "src/components/projects/ProjectSectionTabs.tsx",
    "src/components/projects/EpisodeCard.tsx",
    "src/components/projects/EpisodeGrid.tsx",
    "src/components/projects/AssetLibraryPanel.tsx",
    "src/app/(studio)/(chrome)/projects/[projectId]/page.tsx",
    "src/app/(studio)/(chrome)/projects/[projectId]/add-episode-form.tsx",
  ];
  const source = files.map((file) => readFileSync(file, "utf8")).join("\n");
  expect(source).toContain("Back to Projects");
  expect(source).toContain("0 characters");
  expect(source).toContain("0 scenes");
  expect(source).toContain("Add episode");
  expect(source).toContain("Episodes");
  expect(source).toContain("Asset library");
  expect(source).toContain("Open studio");
  expect(source).toContain("/raw");
  expect(source).toContain("Extraction comes after a locked script.");
  expect(source).toContain("/script");
  expect(source).toContain("border-b-2");
  expect(source).toContain("border-accent");
  expect(source).not.toContain("max-w-3xl");
  expect(source).not.toContain("StudioTopBar");
  expect(source).not.toContain("huobao");
  expect(source).not.toContain(".update(");
  expect(source).not.toContain("projects.aspect_ratio");
});
