import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Fact } from "../../../src/lib/domain/fact";
import { extractPrompt } from "../../../src/lib/assets/extract-prompt";
import { gateRewriteScript } from "../../../src/lib/facts/contradiction";
import { rewritePrompt } from "../../../src/lib/facts/rewrite-prompt";
import {
  carriedFacts,
  closeOpenSpans,
  compareSceneNumbers,
  coveringFactInstruction,
  firstSceneNumber,
} from "../../../src/lib/facts/span";
import { applyFakeMuapiResult, type FakeMuapiResult } from "../../../src/lib/jobs/muapi-result";
import { buildAssetPrompt } from "../../../src/lib/prompts/build";

function coat(statement: string, fromScene: string, untilScene: string | null): Fact {
  return {
    id: statement,
    episodeId: "episode-1",
    kind: "wardrobe",
    subject: "Ada",
    statement,
    stillTrue: untilScene == null,
    sourceEpisodeId: "episode-1",
    fromScene,
    untilScene,
  };
}

test("scene numbers keep an omitted number and place a letter suffix after it", () => {
  expect(compareSceneNumbers("S03", "S03A")).toBeLessThan(0);
  expect(compareSceneNumbers("S03A", "S04")).toBeLessThan(0);
  expect(firstSceneNumber("## S02A | INT · Room | Night\nAction.")).toBe("S02A");
  expect(firstSceneNumber("")).toBe("S01");
});

test("a new span closes the open span, and the next episode inherits only the open one", () => {
  const dry = coat("The coat is dry.", "S01", null);
  const closed = closeOpenSpans([dry], { kind: "wardrobe", subject: "Ada", fromScene: "S04" });
  expect(closed).toEqual([
    {
      ...dry,
      untilScene: "S04",
      stillTrue: false,
    },
  ]);

  const wet = coat("The coat is wet.", "S04", null);
  const next = carriedFacts([closed[0], wet], "");
  expect(next).toHaveLength(1);
  expect(next[0]?.statement).toBe("The coat is wet.");
  expect(next[0]?.fromScene).toBe("S01");
  expect(next[0]?.untilScene).toBeNull();
  expect(next[0]?.stillTrue).toBe(true);

  const inserted = carriedFacts([wet], "## S02A | INT · Gate | Dusk");
  expect(inserted[0]?.fromScene).toBe("S02A");
});

function completed(outputText: string): FakeMuapiResult {
  return {
    status: "completed",
    amountUsd: 0.25,
    refunded: false,
    billed: true,
    outputText,
    failureReason: null,
    requestId: null,
  };
}

test("an S02 prompt keeps the dry coat and the next episode inherits the wet coat", () => {
  const dry = coat("The coat is dry.", "S01", "S03");
  const wet = coat("The coat is wet.", "S04", null);
  const prompt = rewritePrompt("## S02 | INT · Room | Night", [dry, wet], null, null, "S02");
  expect(prompt).toContain("Fact: wardrobe: Ada: The coat is dry.");
  expect(prompt).toContain(coveringFactInstruction);
  expect(prompt).not.toContain("The coat is wet.");

  const still = buildAssetPrompt({
    kind: "character",
    name: "Ada",
    facts: { appearance: "A calm face." },
    seasonFacts: [dry, wet],
    sceneNumber: "S02",
  });
  expect(still).toContain("Fact: wardrobe: Ada: The coat is dry.");
  expect(still).toContain(coveringFactInstruction);
  expect(still).not.toContain("The coat is wet.");

  const extracted = extractPrompt("character", "Ada enters.", [], [dry, wet], "S02");
  expect(extracted).toContain("The coat is dry.");
  expect(extracted).not.toContain("The coat is wet.");

  const dropped = gateRewriteScript(applyFakeMuapiResult(1.5, completed("The coat is wet.")), [dry, wet], "S02");
  expect(dropped.script).toBeNull();
  expect(dropped.contradiction).toEqual({ subject: "Ada", statement: "The coat is dry." });
  expect(dry.statement).toBe("The coat is dry.");
  expect(dry.untilScene).toBe("S03");

  const kept = gateRewriteScript(applyFakeMuapiResult(1.5, completed("The coat is dry.")), [dry, wet], "S02");
  expect(kept).toEqual({ script: "The coat is dry.", contradiction: null });

  const next = carriedFacts([dry, wet], "");
  expect(next).toHaveLength(1);
  expect(next[0]?.statement).toBe("The coat is wet.");
  expect(next[0]?.fromScene).toBe("S01");
  expect(next[0]?.untilScene).toBeNull();
});

test("the span migration copies only an open span onto the new episode's first scene", () => {
  const sql = readFileSync("supabase/migrations/20261204150000_fact_scene_spans.sql", "utf8");
  expect(sql).toContain("add column from_scene text not null default 'S01'");
  expect(sql).toContain("add column until_scene text");
  expect(sql).toContain("set until_scene = 'S01'");
  expect(sql).toContain("where still_true is false");
  expect(sql).toContain("and facts.until_scene is null");
  expect(sql).toContain("carried_from_scene");
  expect(sql).not.toContain("facts.still_true is true");
  expect(sql).toContain("until_scene = trimmed_from");
});
