import { expect, test } from "vitest";
import { buildChatBody } from "../../../src/lib/jobs/catalog";
import { applyFakeMuapiResult, type FakeMuapiResult } from "../../../src/lib/jobs/muapi-result";
import type { Fact } from "../../../src/lib/domain/fact";
import {
  factContradictionMessage,
  gateRewriteScript,
} from "../../../src/lib/facts/contradiction";
import { rewritePrompt } from "../../../src/lib/facts/rewrite-prompt";

const promptSchema = {
  required: ["prompt"],
  properties: {
    prompt: { type: "string" },
    model: { type: "string" },
  },
};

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
  };
}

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

test("the rewrite prompt keeps still-true facts and leaves a prompt-only body", () => {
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
  const prompt = rewritePrompt("Once upon a time.", facts);
  expect(prompt).toContain("Still true, do not contradict:");
  expect(prompt).toContain("motive: Ada: Ada wants the key.");
  expect(prompt).not.toContain("Bob left the house.");
  expect(buildChatBody(promptSchema, prompt)).toEqual({ prompt });

  expect(rewritePrompt("Once upon a time.", [facts[1]])).toBe("Once upon a time.");
  expect(buildChatBody(promptSchema, "raw")).toEqual({ prompt: "raw" });
});

test("a faked rewrite that drops a still-true statement is rejected and the fact stays", () => {
  const stored = fact();
  const dropped = gateRewriteScript(applyFakeMuapiResult(1.5, completed("INT. ROOM")), [stored]);
  expect(dropped.script).toBeNull();
  expect(dropped.contradiction).toEqual({
    subject: "Ada",
    statement: "Ada wants the key.",
  });
  expect(stored.statement).toBe("Ada wants the key.");
  expect(stored.stillTrue).toBe(true);
  expect(
    factContradictionMessage({ subject: "Ada", statement: "Ada wants the key." }),
  ).toBe("This rewrite contradicts Ada: Ada wants the key. The fact was not changed.");

  const kept = gateRewriteScript(
    applyFakeMuapiResult(1.5, completed("INT. ROOM\nAda wants the key.")),
    [stored],
  );
  expect(kept).toEqual({
    script: "INT. ROOM\nAda wants the key.",
    contradiction: null,
  });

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
    [stored],
  );
  expect(failed).toEqual({ script: null, contradiction: null });
});
