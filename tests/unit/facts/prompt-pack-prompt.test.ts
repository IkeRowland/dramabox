import { expect, test } from "vitest";
import type { Fact } from "../../../src/lib/domain/fact";
import { rewritePrompt } from "../../../src/lib/facts/rewrite-prompt";
import { buildChatBody } from "../../../src/lib/jobs/catalog";

const promptSchema = {
  required: ["prompt"],
  properties: {
    prompt: { type: "string" },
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

test("a pack body is prepended and the chat body stays prompt-only", () => {
  const prompt = rewritePrompt("Once upon a time.", facts, "Write in short lines.");
  expect(
    prompt.startsWith(
      "Write in short lines.\n\nWrite a shooting script of scene headings, action paragraphs, and dialogue.",
    ),
  ).toBe(true);
  expect(prompt).toContain("## S01 | INT \u00B7 Location | Dusk");
  expect(prompt).toContain("EXT");
  expect(prompt).toContain("CharacterName: (state) line");
  expect(prompt).toContain("Once upon a time.");
  expect(prompt).toContain("Still true, do not contradict:");
  expect(prompt).toContain("motive: Ada: Ada wants the key.");
  expect(prompt).not.toContain("Bob left the house.");

  const body = buildChatBody(promptSchema, prompt);
  expect(body).toEqual({ prompt });
  expect(body !== null && "system_prompt" in body).toBe(false);
});

test("a blank pack leaves the story string and does not start with a blank line", () => {
  const plain = rewritePrompt("Once upon a time.", facts);
  const blank = rewritePrompt("Once upon a time.", facts, "  ");
  expect(blank).toBe(plain);
  expect(rewritePrompt("Once upon a time.", facts, null)).toBe(plain);
  expect(plain.startsWith("\n")).toBe(false);
  expect(plain.startsWith("Write a shooting script of scene headings, action paragraphs, and dialogue.")).toBe(
    true,
  );
});
