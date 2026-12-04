import { expect, test } from "vitest";
import { extractPrompt } from "../../../src/lib/assets/extract-prompt";
import type { Fact } from "../../../src/lib/domain/fact";
import { buildChatBody } from "../../../src/lib/jobs/catalog";

const promptSchema = {
  required: ["prompt"],
  properties: { prompt: { type: "string" } },
};

function fact(
  partial: Pick<Fact, "kind" | "subject" | "statement" | "stillTrue"> &
    Partial<Pick<Fact, "fromScene" | "untilScene">>,
): Fact {
  const fromScene = partial.fromScene ?? "S01";
  const untilScene =
    partial.untilScene === undefined ? (partial.stillTrue ? null : fromScene) : partial.untilScene;
  return {
    id: `${partial.kind}-${partial.subject}`,
    episodeId: "episode-1",
    sourceEpisodeId: "episode-1",
    ...partial,
    fromScene,
    untilScene,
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

test("a scene extract names the city and allows only unplaced as the other token", () => {
  const prompt = extractPrompt("scene", "They reach Lagos.", [], []);
  expect(prompt).toContain("Place: the city or town this scene is in.");
  expect(prompt).toContain("Light: the daylight or night light of that city.");
  expect(prompt).toContain("Ground: the street, soil, or roofs that separate it from another city.");
  expect(prompt).toContain("Movement: how people and traffic move there.");
  expect(prompt).toContain("Distinguish: one line that keeps this city from being filmed as another.");
  expect(prompt).toContain("Site: the home or the public building this room or facade belongs to.");
  expect(prompt).toContain("Kind: home or public.");
  expect(prompt).toContain("Materials: the surfaces, colors, and objects this site repeats inside and outside.");
  expect(prompt).toContain("Condition: how kept or how worn this site is.");
  expect(prompt).toContain("Side: interior or exterior, from INT or EXT when the heading has it.");
  expect(prompt).toContain("One person's rooms and gate share a site. Another person's home is a different site.");
  expect(prompt).toContain("Do not give two sites the same materials.");
  expect(prompt).toContain(
    "Use Place: unplaced when the script says back home or the capital and more than one city is already possible.",
  );
  expect(prompt).toContain("A city is not a visual style.");
});

test("the character prompt keeps the format, a project name, and a still-true wardrobe fact", () => {
  const prompt = extractPrompt("character", "Ada enters.", ["Lin Xiaoyu"], [wardrobe, sword]);
  expect(prompt).toContain("Lin Xiaoyu");
  expect(prompt).toContain("wardrobe: Ada: Ada wears a grey coat.");
  expect(prompt).toContain("Character: Name");
  expect(prompt).toContain("Note: text");
  expect(prompt).toContain("Sample: text");
  expect(prompt).toContain("Leave Note or Sample blank when the script does not show it.");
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
