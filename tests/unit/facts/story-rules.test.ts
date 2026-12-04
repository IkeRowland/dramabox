import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { SeasonEnding } from "../../../src/components/studio/SeasonEnding";
import { FactLedger } from "../../../src/components/script/FactLedger";
import { applyFakeMuapiResult, type FakeMuapiResult } from "../../../src/lib/jobs/muapi-result";
import {
  factContradictionMessage,
  gateRewriteScript,
} from "../../../src/lib/facts/contradiction";
import { rewritePrompt } from "../../../src/lib/facts/rewrite-prompt";

const episodeId = "22222222-2222-4222-8222-222222222222";
const worldRule = "The father is never seen.";
const styleNever = "no text";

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

test("the rewrite prompt keeps one story rule and leaves the style never-line out", () => {
  const stored = { worldRules: worldRule, styleNever };
  const prompt = rewritePrompt("Once upon a time.", [], null, null, null, null, stored);
  expect(prompt).toContain("Story rules:");
  expect(prompt).toContain(worldRule);
  expect(prompt).toContain("Do not break a story rule. Do not copy these rules into a visual style.");
  expect(prompt).not.toContain(styleNever);

  const blank = rewritePrompt("Once upon a time.", [], null, null, null, null, {
    worldRules: "   ",
    styleNever,
  });
  expect(blank).toBe(rewritePrompt("Once upon a time.", []));
  expect(blank).not.toContain("Story rules:");
  expect(blank).not.toContain(styleNever);

  const pictures = readFileSync("src/lib/prompts/build.ts", "utf8");
  expect(pictures).not.toContain("Story rules:");
  expect(pictures).not.toContain("world_rules");
  expect(stored.styleNever).toBe(styleNever);
  expect(stored.worldRules).toBe(worldRule);
});

test("a rewrite that breaks a story rule is shown and the saved rule stays", () => {
  const stored = { worldRules: worldRule };
  const dropped = gateRewriteScript(
    applyFakeMuapiResult(1.5, completed("INT. ROOM\nThe father walks in.")),
    [],
    null,
    stored.worldRules,
  );
  expect(dropped.script).toBeNull();
  expect(dropped.contradiction).toEqual({
    subject: "Story rules",
    statement: worldRule,
  });
  expect(stored.worldRules).toBe(worldRule);
  expect(factContradictionMessage(dropped.contradiction!)).toBe(
    "This rewrite contradicts Story rules: The father is never seen. The fact was not changed.",
  );

  const shown = renderToStaticMarkup(
    createElement(FactLedger, {
      episodeId,
      facts: [],
      contradiction: dropped.contradiction,
    }),
  );
  expect(shown).toContain(
    "This rewrite contradicts Story rules: The father is never seen. The fact was not changed.",
  );
  const editor = renderToStaticMarkup(
    createElement(SeasonEnding, {
      episodeId,
      boundary: "The reunion",
      worldRules: stored.worldRules,
    }),
  );
  expect(editor).toContain(worldRule);
  expect(stored.worldRules).toBe("The father is never seen.");

  const kept = gateRewriteScript(
    applyFakeMuapiResult(1.5, completed(`INT. ROOM\n${worldRule}`)),
    [],
    null,
    stored.worldRules,
  );
  expect(kept).toEqual({
    script: `INT. ROOM\n${worldRule}`,
    contradiction: null,
  });
  expect(stored.worldRules).toBe(worldRule);

  const failed = gateRewriteScript(
    applyFakeMuapiResult(1.5, {
      status: "failed",
      amountUsd: null,
      refunded: false,
      billed: false,
      outputText: "INT. ROOM",
      failureReason: null,
      requestId: null,
    }),
    [],
    null,
    stored.worldRules,
  );
  expect(failed).toEqual({ script: null, contradiction: null });
  expect(stored.worldRules).toBe(worldRule);
});
