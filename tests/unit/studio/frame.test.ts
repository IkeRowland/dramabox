import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  byNewest,
  currentStageId,
  emptyTasksCopy,
  episodePillLabel,
  isStageBlocked,
  jobStageLabel,
  jobStatusWord,
  modelMenuRows,
  phaseLabel,
  progressSegments,
  railCollapsedStorageKey,
  railGroups,
  railRows,
  readRailCollapsed,
  sandboxPillLabel,
  stageLine,
  studioCountLine,
  videoProductionReady,
  writeRailCollapsed,
  type FrameEpisode,
} from "../../../src/lib/studio/frame";

const empty: FrameEpisode = { rawText: "", scriptLockedAt: null, status: "draft" };
const drafted: FrameEpisode = { rawText: "A street.", scriptLockedAt: null, status: "draft" };
const locked: FrameEpisode = {
  rawText: "A street.",
  scriptLockedAt: "2026-12-01T00:00:00.000Z",
  status: "locked",
};
const done: FrameEpisode = {
  rawText: "A street.",
  scriptLockedAt: "2026-12-01T00:00:00.000Z",
  status: "done",
};

test("the rail lists the three groups and four stages in order", () => {
  const rows = railRows("ep-1", "/script", empty);
  expect(rows.map((row) => row.label)).toEqual([
    "Script",
    "Asset production",
    "Video production",
    "Merge and export",
  ]);
  expect(railGroups(rows).map((group) => group.label)).toEqual(["Script", "Production", "Export"]);
  expect(rows.map((row) => row.href)).toEqual([
    "/episodes/ep-1/script",
    "/episodes/ep-1/assets",
    "/episodes/ep-1/shots",
    "/episodes/ep-1/merge",
  ]);
  expect(rows.map((row) => row.label)).not.toContain("Raw content");
  expect(rows.map((row) => row.label)).not.toContain("AI rewrite");
});

test("an empty draft marks script as current and the later rows as blocked", () => {
  const rows = railRows("ep-1", "/merge", empty);
  expect(rows.map((row) => row.marker)).toEqual(["current", "blocked", "blocked", "blocked"]);
  expect(rows.find((row) => row.id === "merge")).toMatchObject({
    open: true,
    marker: "blocked",
    href: "/episodes/ep-1/merge",
  });
  expect(isStageBlocked("merge", empty)).toBe(true);
  expect(currentStageId(empty)).toBe("script");
  expect(progressSegments("/merge", empty).map((segment) => [segment.label, segment.state])).toEqual([
    ["Script", "current"],
    ["Asset production", "empty"],
    ["Video production", "empty"],
    ["Export", "empty"],
  ]);
});

test("a drafted episode keeps asset production blocked until the script is locked", () => {
  expect(drafted.scriptLockedAt).toBeNull();
  expect(isStageBlocked("assets", drafted)).toBe(true);
  expect(railRows("ep-1", "/assets", drafted).find((row) => row.id === "assets")?.marker).toBe(
    "blocked",
  );
  expect(currentStageId(locked)).toBe("assets");
  expect(railRows("ep-1", "/assets", locked).find((row) => row.id === "assets")?.marker).toBe(
    "current",
  );
});

test("raw text does not complete the script, and the script row stays current", () => {
  const rows = railRows("ep-1", "/script", drafted);
  expect(rows.map((row) => row.marker)).toEqual(["current", "blocked", "blocked", "blocked"]);
  expect(stageLine("/script")).toBe("Stage · Script");
  expect(stageLine("/raw")).toBe("Stage · Script");
  expect(phaseLabel("/script")).toBe("Script");
  expect(progressSegments("/script", drafted)[0]).toMatchObject({ label: "Script", state: "current" });
});

test("a locked script with a character and a scene leaves video production unblocked", () => {
  const ready: FrameEpisode = {
    ...locked,
    hasCharacter: true,
    hasScene: true,
  };
  const rows = railRows("ep-1", "/shots", ready);
  expect(videoProductionReady(ready)).toBe(true);
  expect(videoProductionReady(locked)).toBe(false);
  expect(rows.find((row) => row.id === "shots")?.marker).not.toBe("blocked");
  expect(rows.find((row) => row.id === "assets")?.marker).not.toBe("complete");
  expect(rows.find((row) => row.id === "merge")?.marker).toBe("blocked");
  expect(ready.status).toBe("locked");
  expect(rows.map((row) => row.label)).not.toContain("Lip-sync");
});

test("a locked script fills the script step and moves current to asset production", () => {
  const rows = railRows("ep-1", "/assets", locked);
  expect(rows.map((row) => row.marker)).toEqual(["complete", "current", "blocked", "blocked"]);
  expect(progressSegments("/assets", locked).map((segment) => segment.state)).toEqual([
    "filled",
    "current",
    "empty",
    "empty",
  ]);
  expect(phaseLabel("/shots")).toBe("Production");
  expect(phaseLabel("/merge")).toBe("Export");
});

test("a done episode marks every stage complete and brightens the open step", () => {
  const rows = railRows("ep-1", "/merge", done);
  expect(rows.every((row) => row.marker === "complete")).toBe(true);
  expect(currentStageId(done)).toBeNull();
  expect(progressSegments("/merge", done).map((segment) => segment.state)).toEqual([
    "filled",
    "filled",
    "filled",
    "current",
  ]);
});

test("blank raw text still leaves the script row open", () => {
  const blank: FrameEpisode = { rawText: "   ", scriptLockedAt: null, status: "draft" };
  expect(railRows("ep-1", "/raw", blank).find((row) => row.id === "script")?.marker).toBe("current");
  expect(isStageBlocked("script", blank)).toBe(false);
});

test("the episode pill shows the position and the count", () => {
  expect(episodePillLabel(2, 4)).toBe("Episode 2 of 4");
  expect(episodePillLabel(2, null)).toBe("Episode 2");
  expect(studioCountLine(0, 0)).toBe("0 characters · 0 shots");
});

test("model menus have one row and the sandbox pill is labeled", () => {
  expect(modelMenuRows).toEqual(["Not chosen"]);
  expect(emptyTasksCopy).toBe("No jobs on this episode yet.");
  expect(sandboxPillLabel(12)).toBe("Sandbox 12");
  expect(sandboxPillLabel(1.5)).toBe("Sandbox 1.5");
  expect(sandboxPillLabel(null)).toBe("Credits could not be loaded.");
});

test("task rows keep the newest job first and use status words", () => {
  expect(
    byNewest([
      { id: "older", createdAt: "2026-12-01T00:00:00.000Z" },
      { id: "newer", createdAt: "2026-12-01T01:00:00.000Z" },
    ]).map((row) => row.id),
  ).toEqual(["newer", "older"]);
  expect(jobStageLabel("rewrite")).toBe("Rewrite");
  expect(jobStatusWord("failed")).toBe("Failed");
  expect(jobStatusWord("blocked")).toBe("Blocked");
});

test("rail collapse is stored for the tab and does not write another key", () => {
  const saved = new Map<string, string>();
  const storage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => {
      saved.set(key, value);
    },
  };
  expect(readRailCollapsed(storage)).toBe(false);
  writeRailCollapsed(storage, true);
  expect(readRailCollapsed(storage)).toBe(true);
  expect([...saved.keys()]).toEqual([railCollapsedStorageKey]);
  writeRailCollapsed(storage, false);
  expect(readRailCollapsed(storage)).toBe(false);
  expect(
    readRailCollapsed({
      getItem() {
        throw new Error("blocked");
      },
    }),
  ).toBe(false);
});

function walk(dir: string, hits: string[]) {
  for (const name of readdirSync(dir)) {
    const filePath = join(dir, name);
    if (statSync(filePath).isDirectory()) {
      walk(filePath, hits);
      continue;
    }
    if (name.endsWith(".tsx") || name.endsWith(".ts")) hits.push(filePath);
  }
}

test("episode routes keep the studio frame and leave the global header off", () => {
  const episodeFiles: string[] = [];
  walk("src/app/(studio)/episodes", episodeFiles);
  expect(episodeFiles.length).toBeGreaterThan(0);
  for (const filePath of episodeFiles) {
    const source = readFileSync(filePath, "utf8");
    expect(filePath).not.toContain("(chrome)");
    expect(source).not.toContain("GlobalHeader");
  }

  const shell = readFileSync("src/components/studio/StudioShell.tsx", "utf8");
  expect(shell).toContain("fixed inset-0");
  expect(shell).toContain("h-screen");
  expect(shell).toContain("overflow-hidden");
  expect(shell).toContain("studioCountLine(0, 0)");
  expect(shell).toContain('order("created_at", { ascending: false })');
  expect(shell).toContain("byNewest");

  const rail = readFileSync("src/components/studio/StudioRail.tsx", "utf8");
  expect(rail).toContain("w-[240px]");
  expect(rail).toContain("w-[56px]");
  expect(rail).toContain("sessionStorage");
  expect(rail).not.toContain("localStorage");
  expect(rail).not.toContain("theme");
  expect(rail).toContain("Collapse sidebar");
  expect(rail).toContain("Refresh data");

  const bar = readFileSync("src/components/studio/StudioTopBar.tsx", "utf8");
  expect(bar).toContain("Back to project");
  expect(bar).toContain("Resolution");
  expect(bar).not.toMatch(/api key/i);
  expect(bar).not.toContain("apiKey");
  expect(bar).not.toContain("baseUrl");
  expect(bar).not.toContain("provider");

  const menu = readFileSync("src/components/studio/ModelPill.tsx", "utf8");
  expect(menu).toContain("modelMenuRows");
  expect(menu).not.toMatch(/deepseek|gpt-image|seedance|claude|gemini/i);

  const drawer = readFileSync("src/components/studio/TasksDrawer.tsx", "utf8");
  expect(drawer).toContain("w-[360px]");
  expect(drawer).toContain("emptyTasksCopy");
  expect(drawer).toContain("bg-raised");

  const reload = readFileSync("src/components/studio/ReloadEpisodeButton.tsx", "utf8");
  expect(reload).toContain('from "next/navigation"');
  expect(reload).toContain("router.refresh()");
  expect(reload).not.toContain("router.push");
  expect(reload).toContain("Refresh data");
});
