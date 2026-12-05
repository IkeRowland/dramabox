import { expect, test } from "vitest";
import type { Fact } from "../../../src/lib/domain/fact";
import { imageJobGate, sceneStillsAfterSpan } from "../../../src/lib/assets/scene-state";
import { coveringFactInstruction } from "../../../src/lib/facts/span";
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

test("an S02 still uses the dry coat and leaves the wet coat out", () => {
  const dry = coat("The coat is dry.", "S01", "S04");
  const wet = coat("The coat is wet.", "S04", null);
  const prompt = buildAssetPrompt({
    kind: "scene",
    name: "Room",
    facts: { location: "Room", time: "Night", description: "An empty room.", lighting: "Dim" },
    seasonFacts: [dry, wet],
    sceneNumber: "S02",
  });

  expect(prompt).toContain("The coat is dry.");
  expect(prompt).not.toContain("The coat is wet.");
  expect(prompt).toContain("Use the fact that covers this scene. Do not use a state from a later scene.");
  expect(prompt).toContain(coveringFactInstruction);
});

test("the character sheet uses the first-scene coat and leaves the later coat out", () => {
  const dry = coat("The coat is dry.", "S01", "S04");
  const wet = coat("The coat is wet.", "S04", null);
  const prompt = buildAssetPrompt({
    kind: "character",
    name: "Ada",
    facts: { appearance: "A calm face.", styling: "A grey coat." },
    seasonFacts: [dry, wet],
  });
  expect(prompt).toContain("The coat is dry.");
  expect(prompt).not.toContain("The coat is wet.");
});

test("an open hair blank creates no image job and a decided blank does not", () => {
  const open = imageJobGate([{ field: "hair", status: "open" }]);
  expect(open.message).toBe("Decide the open facts first. hair");
  expect(open.jobs).toEqual([]);

  const decided = imageJobGate([{ field: "hair", status: "decided" }]);
  expect(decided.message ?? "").not.toContain("Decide the open facts first. hair");
  expect(decided.jobs).toEqual([]);
});

test("a span saved at S04 unapproves that still and leaves S02 approved", () => {
  const scenes = [
    {
      id: "scene-s02",
      sceneNumber: "S02",
      approved: true,
      prompt: "The dry room.",
      promptStale: false,
    },
    {
      id: "scene-s04",
      sceneNumber: "S04",
      approved: true,
      prompt: "The wet room.",
      promptStale: false,
    },
  ];
  const next = sceneStillsAfterSpan(scenes, {
    fromScene: "S04",
    untilScene: null,
    stillTrue: true,
  });
  const earlier = next.find((scene) => scene.id === "scene-s02");
  const covered = next.find((scene) => scene.id === "scene-s04");
  expect(earlier).toEqual(scenes[0]);
  expect(earlier?.approved).toBe(true);
  expect(earlier?.prompt).toBe("The dry room.");
  expect(covered?.approved).toBe(false);
  expect(covered?.promptStale).toBe(true);
  expect(covered?.prompt).toBe("The wet room.");
});
