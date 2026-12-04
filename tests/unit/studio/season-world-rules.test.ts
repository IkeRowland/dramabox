import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { SeasonEnding } from "../../../src/components/studio/SeasonEnding";
import {
  mapSeasonWorldRulesError,
  parseSeasonWorldRules,
} from "../../../src/lib/studio/season-world-rules";

const episodeId = "22222222-2222-4222-8222-222222222222";

test("story rules accept the episode and the text only", () => {
  expect(parseSeasonWorldRules({ episodeId, worldRules: "The father is never seen." })).toEqual({
    episodeId,
    worldRules: "The father is never seen.",
  });
  expect(parseSeasonWorldRules({ episodeId, worldRules: "" })).toEqual({
    episodeId,
    worldRules: "",
  });
  expect(
    parseSeasonWorldRules({ episodeId, worldRules: "The father is never seen.", boundary: "End" }),
  ).toBeNull();
  expect(parseSeasonWorldRules({ episodeId, worldRules: "The father is never seen.", seasonId: episodeId })).toBeNull();
});

test("story rule errors use the first line", () => {
  expect(mapSeasonWorldRulesError("not_authenticated")).toEqual({
    code: "unauthenticated",
    message: "You need to sign in.",
  });
  expect(mapSeasonWorldRulesError("forbidden")).toEqual({
    code: "forbidden",
    message: "You are not in an organization.",
  });
  expect(mapSeasonWorldRulesError("season_not_found")).toEqual({
    code: "validation",
    message: "That season could not be found.",
  });
  expect(mapSeasonWorldRulesError("invalid_world_rules\nCONTEXT: 1")).toEqual({
    code: "validation",
    message: "Check the text and try again.",
  });
  expect(mapSeasonWorldRulesError("invalid_boundary")).toBeNull();
});

test("story rules sit under the season ending", () => {
  const html = renderToStaticMarkup(
    createElement(SeasonEnding, {
      episodeId,
      boundary: "The reunion",
      worldRules: "The father is never seen.",
    }),
  );
  const ending = html.indexOf("Season ending");
  const rules = html.indexOf("Story rules");
  const helper = html.indexOf("What this story never does.");
  expect(ending).toBeGreaterThanOrEqual(0);
  expect(rules).toBeGreaterThan(ending);
  expect(helper).toBeGreaterThan(rules);
  expect(html).toContain("The reunion");
  expect(html).toContain("The father is never seen.");
  expect(html).not.toContain("no text");

  const shell = readFileSync("src/components/studio/StudioShell.tsx", "utf8");
  expect(shell).toContain("worldRules={seasonWorldRules}");
  expect(shell).toContain("world_rules");
  const migration = readFileSync("supabase/migrations/20261204190000_season_world_rules.sql", "utf8");
  expect(migration).toContain("world_rules text not null default ''");
  expect(migration).not.toContain("set boundary");
});
