import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { extractPrompt } from "../../../src/lib/assets/extract-prompt";
import { buildStoryboardPrompt } from "../../../src/lib/prompts/build";
import {
  formatLockDate,
  retainRevision,
  sceneNumberConflict,
  sceneNumberUsed,
  sceneNumbersIn,
  scriptWithoutOmittedScenes,
  type ScriptRevisionSnapshot,
} from "../../../src/lib/script/revisions";

const firstScript = [
  "## S01 | INT · Room | Dusk",
  "Ada waits.",
  "## S02 | INT · Kitchen | Night",
  "The kettle boils.",
  "## S03 | EXT · Street | Day",
  "Ada crosses.",
].join("\n");

const revisedScript = [
  "## S01 | INT · Room | Dusk",
  "Ada waits.",
  "## S02 | OMITTED",
  "## S02A | INT · Hall | Day",
  "Ada enters the hall.",
  "## S03 | EXT · Street | Day",
  "Ada crosses.",
].join("\n");

test("the lock date is the stored calendar day", () => {
  expect(formatLockDate("2026-12-03T15:04:05.000Z")).toBe("Locked 3 Dec 2026");
  expect(formatLockDate("2026-01-09T00:00:00+00:00")).toBe("Locked 9 Jan 2026");
  expect(formatLockDate("not-a-date")).toBeNull();
  const page = readFileSync("src/app/(studio)/episodes/[episodeId]/script/page.tsx", "utf8");
  const column = readFileSync("src/components/script/ScriptColumn.tsx", "utf8");
  const formatter = readFileSync("src/lib/script/revisions.ts", "utf8");
  const shots = readFileSync("src/app/(studio)/episodes/[episodeId]/shots/page.tsx", "utf8");
  expect(page).not.toContain("Date.now");
  expect(column).not.toContain("Date.now");
  expect(formatter).not.toContain("Date.now");
  expect(shots).not.toContain("Date.now");
  expect(page).toContain("scriptLockedAt={episode.scriptLockedAt}");
});

test("omitting S02 and inserting S02A keeps S01 and S03, and both snapshots stay", () => {
  const first: ScriptRevisionSnapshot = {
    body: firstScript,
    sceneNumbers: sceneNumbersIn(firstScript),
  };
  expect(first.sceneNumbers).toEqual(["S01", "S02", "S03"]);
  expect(sceneNumberConflict(revisedScript, [first])).toBeNull();
  expect(sceneNumbersIn(revisedScript)).toEqual(["S01", "S02", "S02A", "S03"]);

  const readable = scriptWithoutOmittedScenes(revisedScript);
  expect(readable).toContain("## S01 | INT · Room | Dusk");
  expect(readable).toContain("## S02A | INT · Hall | Day");
  expect(readable).toContain("## S03 | EXT · Street | Day");
  expect(readable).not.toContain("OMITTED");
  expect(readable).not.toContain("The kettle boils.");

  const reused = revisedScript.replace("## S02 | OMITTED", "## S02 | EXT · Yard | Day");
  expect(sceneNumberConflict(reused, [first])).toBe(sceneNumberUsed);
  const dropped = firstScript.replace("## S02 | INT · Kitchen | Night\nThe kettle boils.\n", "");
  expect(sceneNumberConflict(dropped, [first])).toBe(sceneNumberUsed);

  const snapshots = retainRevision([], first);
  const both = retainRevision(snapshots, {
    body: revisedScript,
    sceneNumbers: sceneNumbersIn(revisedScript),
  });
  expect(both).toHaveLength(2);
  expect(both[0]?.body).toBe(firstScript);
  expect(both[1]?.sceneNumbers).toEqual(["S01", "S02", "S02A", "S03"]);
  expect(both[0]?.body).toContain("## S01 | INT · Room | Dusk");
  expect(both[0]?.body).toContain("## S03 | EXT · Street | Day");

  const extracted = extractPrompt("scene", revisedScript, [], []);
  const storyboard = buildStoryboardPrompt(revisedScript, ["Ada"], ["Room · Dusk"], [], null);
  expect(extracted).not.toContain("The kettle boils.");
  expect(extracted).toContain("Ada enters the hall.");
  expect(storyboard).not.toContain("OMITTED");
  expect(storyboard).toContain("## S03 | EXT · Street | Day");

  const kept = readFileSync("supabase/migrations/20261204140000_keep_scene_numbers.sql", "utf8");
  const stored = readFileSync("supabase/migrations/20261204130000_script_revisions.sql", "utf8");
  const reversalStart = "if lock_episode_script.confirm_repeat is distinct from true";
  const reversalEnd = "if flagged is not null then";
  const reversal = (sql: string) => {
    const from = sql.indexOf(reversalStart);
    const to = sql.indexOf(reversalEnd, from);
    return sql.slice(from, to).replace(/\r\n/g, "\n");
  };
  expect(reversal(kept)).toBe(reversal(stored));
  expect(kept).toContain("scene_number_used");
  expect(kept).toContain("script_without_omitted");
  expect(kept).not.toContain("unlock_episode_script");
});
