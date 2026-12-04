import { expect, test } from "vitest";
import type { Fact } from "../../../src/lib/domain/fact";
import { gateRewriteScript } from "../../../src/lib/facts/contradiction";
import { rewritePrompt } from "../../../src/lib/facts/rewrite-prompt";
import { applyFakeMuapiResult, type FakeMuapiResult } from "../../../src/lib/jobs/muapi-result";

function fact(overrides: Partial<Fact> = {}): Fact {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    episodeId: "22222222-2222-4222-8222-222222222222",
    kind: "motive",
    subject: "Ada",
    statement: "Ada wants the key.",
    stillTrue: true,
    sourceEpisodeId: "22222222-2222-4222-8222-222222222222",
    ...overrides,
    fromScene: overrides.fromScene ?? "S01",
    untilScene:
      overrides.untilScene === undefined
        ? (overrides.stillTrue ?? true)
          ? null
          : (overrides.fromScene ?? "S01")
        : overrides.untilScene,
  };
}

const facts = [
  fact(),
  fact({
    id: "33333333-3333-4333-8333-333333333333",
    kind: "event",
    subject: "Bob",
    statement: "Bob left the house.",
    stillTrue: false,
  }),
];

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

test("the rewrite prompt asks for a shooting script and keeps the pack and the fact", () => {
  const prompt = rewritePrompt("Once upon a time.", facts, "Write in short lines.");
  expect(prompt).toContain("## S01 | INT \u00B7 Location | Dusk");
  expect(prompt).toContain("CharacterName: (state) line");
  expect(prompt).toContain("motive: Ada: Ada wants the key.");
  expect(prompt).toContain("Write in short lines.");
  expect(prompt).toContain("Write no shot size, angle, or camera move.");
  expect(prompt).toContain("about 30 to 60 seconds");
  expect(prompt).toContain(
    "Add no scene, reversal, humiliation, or rescue that the raw text does not contain.",
  );
});

test("a faked billed rewrite keeps a script that still states the fact", () => {
  const stored = fact();
  const outputText =
    "## S01 | INT \u00B7 Room | Dusk\nAda looks at the door.\nAda: (quiet) Ada wants the key.";
  const kept = gateRewriteScript(applyFakeMuapiResult(1.5, completed(outputText)), [stored]);
  expect(kept).toEqual({ script: outputText, contradiction: null });
});

test("a faked billed rewrite that drops the still-true statement is rejected", () => {
  const stored = fact();
  const dropped = gateRewriteScript(
    applyFakeMuapiResult(1.5, completed("## S01 | INT \u00B7 Room | Dusk")),
    [stored],
  );
  expect(dropped.script).toBeNull();
  expect(dropped.contradiction).toEqual({
    subject: "Ada",
    statement: "Ada wants the key.",
  });
  expect(stored.statement).toBe("Ada wants the key.");
  expect(stored.stillTrue).toBe(true);
});
