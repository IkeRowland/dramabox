import { expect, test } from "vitest";
import type { Fact } from "../../../src/lib/domain/fact";
import { buildChatBody } from "../../../src/lib/jobs/catalog";
import { buildAssetPrompt, storeAssetPrompt } from "../../../src/lib/prompts/build";

const wardrobe: Fact = {
  id: "fact-wardrobe",
  episodeId: "episode-1",
  kind: "wardrobe",
  subject: "Lin Xiaoyu",
  statement: "Lin Xiaoyu wears a grey coat.",
  stillTrue: true,
  sourceEpisodeId: "episode-1",
};

const droppedProp: Fact = {
  id: "fact-prop",
  episodeId: "episode-1",
  kind: "prop",
  subject: "Lin Xiaoyu",
  statement: "Lin Xiaoyu holds a sword.",
  stillTrue: false,
  sourceEpisodeId: "episode-1",
};

const characterPassage = "A front-face close-up and three equal-height full-body views.";
const scenePassage = "The scene is empty.";
const propPassage = "One object on a white background.";

test("a character prompt names the sheet, the cast, and the still-true wardrobe", () => {
  const prompt = buildAssetPrompt({
    kind: "character",
    name: "Lin Xiaoyu",
    facts: {
      appearance: "A narrow face.",
      styling: "A grey coat.",
    },
    otherNames: ["Ada"],
    seasonFacts: [wardrobe, droppedProp],
    packBody: "House style.",
  });

  expect(prompt.startsWith("House style.\n\n")).toBe(true);
  expect(prompt).toContain("front-face close-up");
  expect(prompt).toContain("three equal-height full-body views");
  expect(prompt).toContain("A narrow face.");
  expect(prompt).toContain("A grey coat.");
  expect(prompt).toContain("Ada");
  expect(prompt).toContain("wardrobe: Lin Xiaoyu: Lin Xiaoyu wears a grey coat.");
  expect(prompt).toContain("House style.");
  expect(prompt).toContain("Include no second person");
  expect(prompt).not.toContain("Lin Xiaoyu holds a sword.");
  expect(prompt).not.toContain("Ink wash");

  const alone = buildAssetPrompt({
    kind: "character",
    name: "Lin Xiaoyu",
    facts: {
      appearance: "A narrow face.",
      styling: "A grey coat.",
    },
    seasonFacts: [droppedProp],
  });
  expect(alone).not.toContain("Other people in this cast");
  expect(alone).not.toContain("Still true");
});

test("a scene prompt stays tall and a prop prompt stays on white", () => {
  const scene = buildAssetPrompt({
    kind: "scene",
    name: "Room",
    facts: {
      location: "Room",
      time: "Dusk",
    },
    aspectRatio: "9:16",
    packBody: "   ",
  });

  expect(scene.startsWith("Build one still prompt for this one scene.")).toBe(true);
  expect(scene).toContain("End by stating the scene is empty.");
  expect(scene).toContain("Aspect ratio: 9:16");
  expect(scene).toContain("composed tall");
  expect(scene).toContain("It is not a wide frame to be cropped later.");
  expect(scene).not.toContain("Do not compose a wide frame to be cropped later.");
  expect(scene).toContain("Room");
  expect(scene).toContain("Dusk");
  expect(scene).not.toContain("House style.");

  const prop = buildAssetPrompt({
    kind: "prop",
    name: "Key",
    facts: {
      description: "A brass key, worn at the teeth.",
    },
  });
  expect(prop).toContain("white background");
  expect(prop).toContain("A brass key, worn at the teeth.");
  expect(prop).toContain("Mention no plot");
});

test("the stored prompt starts with the visual-style fragment", () => {
  for (const passage of [characterPassage, scenePassage, propPassage]) {
    const stored = storeAssetPrompt("Ink wash.", passage);
    expect(stored).toBe(`Ink wash.\n${passage}`);
    expect(stored?.startsWith("Ink wash.")).toBe(true);
  }
  expect(storeAssetPrompt("   ", characterPassage)).toBeNull();
  expect(storeAssetPrompt("Ink wash.", "   ")).toBeNull();
});

test("the still-prompt chat body is the prompt-only schema", () => {
  const prompt = buildAssetPrompt({
    kind: "character",
    name: "Lin Xiaoyu",
    facts: {
      appearance: "A narrow face.",
      styling: "A grey coat.",
    },
    otherNames: ["Ada"],
    seasonFacts: [wardrobe, droppedProp],
    packBody: "House style.",
  });
  const body = buildChatBody(
    {
      required: ["prompt"],
      properties: {
        prompt: { type: "string" },
      },
    },
    prompt,
  );
  expect(body).toEqual({ prompt });
  expect(body).not.toHaveProperty("system_prompt");
});
