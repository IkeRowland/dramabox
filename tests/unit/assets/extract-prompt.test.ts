import { expect, test } from "vitest";
import { extractPrompt } from "../../../src/lib/assets/extract-prompt";
import type { Fact } from "../../../src/lib/domain/fact";
import { buildChatBody } from "../../../src/lib/jobs/catalog";

const promptSchema = {
  required: ["prompt"],
  properties: { prompt: { type: "string" } },
};

function fact(partial: Pick<Fact, "kind" | "subject" | "statement" | "stillTrue">): Fact {
  return {
    id: `${partial.kind}-${partial.subject}`,
    episodeId: "episode-1",
    sourceEpisodeId: "episode-1",
    ...partial,
  };
}

const wardrobe = fact({
  kind: "wardrobe",
  subject: "Ada",
  statement: "Ada wears a grey coat.",
  stillTrue: true,
});

const sword = fact({
  kind: "prop",
  subject: "Ada",
  statement: "Ada holds a sword.",
  stillTrue: false,
});

test("the character prompt keeps the format, a project name, and a still-true wardrobe fact", () => {
  const prompt = extractPrompt("character", "Ada enters.", ["Lin Xiaoyu"], [wardrobe, sword]);
  expect(prompt).toContain("Lin Xiaoyu");
  expect(prompt).toContain("wardrobe: Ada: Ada wears a grey coat.");
  expect(prompt).toContain("Character: Name");
  expect(prompt).not.toContain("Ada holds a sword.");
  expect(prompt.startsWith("Extract the characters in this episode's script.")).toBe(true);
  expect(prompt.endsWith("Ada enters.")).toBe(true);

  const quiet = extractPrompt(
    "character",
    "Ada enters.",
    ["  ", ""],
    [sword, fact({ kind: "motive", subject: "Ada", statement: "Ada wants the door.", stillTrue: true })],
  );
  expect(quiet).not.toContain("Still true");
  expect(quiet).not.toContain("Ada holds a sword.");
  expect(quiet).toContain("Character: Name");

  const body = buildChatBody(promptSchema, prompt);
  expect(body).toEqual({ prompt });
  expect(body).not.toHaveProperty("system_prompt");
});
