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
  fromScene: "S01",
  untilScene: null,
};

const droppedProp: Fact = {
  id: "fact-prop",
  episodeId: "episode-1",
  kind: "prop",
  subject: "Lin Xiaoyu",
  statement: "Lin Xiaoyu holds a sword.",
  stillTrue: false,
  sourceEpisodeId: "episode-1",
  fromScene: "S01",
  untilScene: "S01",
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

test("two cities keep their own ground lines and a character prompt has none", () => {
  const fragment = "flat ink wash, no text";
  const lagos = storeAssetPrompt(fragment, scenePassage, {
    light: "hard noon",
    ground: "red Lagos dust",
    movement: "okada weave through the lane",
    distinguish: "the lagoon stays behind the frame",
  });
  const abuja = storeAssetPrompt(fragment, scenePassage, {
    light: "pale harmattan",
    ground: "wide Abuja asphalt",
    movement: "cars keep their lanes",
    distinguish: "the hills stay far",
  });
  expect(lagos).toBe(
    `${fragment}\n\nLight: hard noon\nGround: red Lagos dust\nMovement: okada weave through the lane\nDistinguish: the lagoon stays behind the frame\n\n${scenePassage}`,
  );
  expect(abuja).toContain("Ground: wide Abuja asphalt");
  expect(abuja).not.toContain("red Lagos dust");
  expect(lagos).not.toContain("wide Abuja asphalt");

  const character = storeAssetPrompt(fragment, characterPassage);
  expect(character).toBe(`${fragment}\n${characterPassage}`);
  expect(character).not.toContain("Ground:");

  const sceneRequest = buildAssetPrompt({
    kind: "scene",
    name: "Street",
    facts: { location: "Street", time: "Day", description: "An empty road.", lighting: "Noon" },
  });
  expect(sceneRequest).toContain("Write no city rules. The city is added after you.");
  expect(sceneRequest).not.toContain("Lagos");
  expect(sceneRequest).not.toContain("Abuja");

  const characterRequest = buildAssetPrompt({
    kind: "character",
    name: "Ada",
    facts: { appearance: "A calm face.", styling: "A grey coat." },
  });
  expect(characterRequest).not.toContain("Write no city rules.");
});

test("two homes keep their materials, and the exterior passage leaves the interior furniture out", () => {
  const fragment = "flat ink wash, no text";
  const place = {
    light: "hard noon",
    ground: "red Lagos dust",
    movement: "people walk",
    distinguish: "the lagoon stays",
  };
  const interiorPassage = "A carved chair sits beside the table.";
  const exteriorPassage = "The red gate faces the lane.";
  const interior = storeAssetPrompt(fragment, interiorPassage, place, {
    materials: "teak panels and white walls",
    condition: "kept",
    side: "interior",
  });
  const exterior = storeAssetPrompt(fragment, exteriorPassage, place, {
    materials: "teak panels and white walls",
    condition: "kept",
    side: "exterior",
  });
  const otherHome = storeAssetPrompt(fragment, "A blue tiled room.", place, {
    materials: "blue tiles and a steel rail",
    condition: "worn",
    side: "interior",
  });
  expect(interior).toBe(
    `${fragment}\n\nLight: hard noon\nGround: red Lagos dust\nMovement: people walk\nDistinguish: the lagoon stays\n\nMaterials: teak panels and white walls\nCondition: kept\nSide: interior\n\n${interiorPassage}`,
  );
  expect(interior).toContain("Materials: teak panels and white walls");
  expect(interior).not.toContain("blue tiles and a steel rail");
  expect(otherHome).not.toContain("teak panels and white walls");
  expect(exterior).toContain("Side: exterior");
  expect(exterior).not.toContain(interiorPassage);
  expect(exterior?.startsWith(`${fragment}\n\nLight: hard noon`)).toBe(true);

  const interiorRequest = buildAssetPrompt({
    kind: "scene",
    name: "Parlor",
    side: "interior",
    facts: { location: "Parlor", time: "Day", description: "An empty room.", lighting: "Noon" },
  });
  expect(interiorRequest).toContain("Describe this room. Do not describe the facade.");
  expect(interiorRequest).not.toContain("Do not describe the furniture inside.");

  const exteriorRequest = buildAssetPrompt({
    kind: "scene",
    name: "Gate",
    side: "exterior",
    facts: { location: "Gate", time: "Day", description: "An empty gate.", lighting: "Noon" },
  });
  expect(exteriorRequest).toContain(
    "Describe the facade, the gate, or the frontage. Do not describe the furniture inside.",
  );
  expect(exteriorRequest).not.toContain("Describe this room. Do not describe the facade.");

  const character = storeAssetPrompt(fragment, characterPassage);
  expect(character).toBe(`${fragment}\n${characterPassage}`);
  expect(character).not.toContain("Materials:");
  expect(character).not.toContain("Side:");
  const prop = storeAssetPrompt(fragment, propPassage);
  expect(prop).toBe(`${fragment}\n${propPassage}`);
  expect(prop).not.toContain("Materials:");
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
