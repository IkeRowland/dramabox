import { expect, test } from "vitest";
import {
  bindExtraction,
  canonicalName,
  parseExtractBlocks,
  storedSceneName,
} from "../../../src/lib/assets/extract-bind";
import type { Fact } from "../../../src/lib/domain/fact";

function fact(partial: Pick<Fact, "kind" | "subject" | "statement" | "stillTrue">): Fact {
  return {
    id: `${partial.kind}-${partial.stillTrue}-${partial.subject}`,
    episodeId: "episode-1",
    sourceEpisodeId: "episode-1",
    ...partial,
  };
}

const coat = fact({
  kind: "wardrobe",
  subject: "Ada",
  statement: "Ada wears a grey coat.",
  stillTrue: true,
});

test("a parenthetical alias binds the existing character", () => {
  expect(canonicalName("Lin Xiaoyu (protagonist)")).toBe("Lin Xiaoyu");
  const parsed = parseExtractBlocks(
    "character",
    [
      "Character: Lin Xiaoyu (protagonist)",
      "Role: protagonist",
      "Appearance: A calm face.",
      "Styling: Ada wears a grey coat.",
    ].join("\n"),
  );
  const bound = bindExtraction(
    "character",
    parsed,
    [{ id: "asset-1", kind: "character", name: "Lin Xiaoyu", facts: {}, deletedAt: null }],
    [coat],
  );
  expect(bound.writes).toEqual([
    {
      action: "update",
      assetId: "asset-1",
      kind: "character",
      name: "Lin Xiaoyu",
      facts: {
        role: "protagonist",
        appearance: "A calm face.",
        styling: "Ada wears a grey coat.",
      },
    },
  ]);
  expect(bound.contradiction).toBeNull();
  expect(coat.statement).toBe("Ada wears a grey coat.");
  expect(coat.stillTrue).toBe(true);
});

test("a casual cup is not saved", () => {
  const parsed = parseExtractBlocks(
    "prop",
    ["Prop: Cup", "Type: vessel", "Description: A small white cup.", "Rank: 1"].join("\n"),
  );
  const bound = bindExtraction("prop", parsed, [], []);
  expect(parsed).toEqual([]);
  expect(bound.writes).toEqual([]);
  expect(bound.addedFacts).toEqual([]);
});

test("a clashing wardrobe is dropped and the fact stays", () => {
  const input = [coat];
  const parsed = parseExtractBlocks(
    "character",
    ["Character: Ada", "Role: protagonist", "Appearance: A calm face.", "Styling: A red hat."].join("\n"),
  );
  const bound = bindExtraction("character", parsed, [], input);
  expect(bound.writes).toEqual([]);
  expect(bound.contradiction).toEqual({ subject: "Ada", statement: "Ada wears a grey coat." });
  expect(input[0]?.statement).toBe("Ada wears a grey coat.");
  expect(input[0]?.stillTrue).toBe(true);
});

test("a new wardrobe is added when the ledger has none", () => {
  const parsed = parseExtractBlocks(
    "character",
    ["Character: Ada", "Role: supporting", "Appearance: A calm face.", "Styling: A grey coat."].join("\n"),
  );
  const bound = bindExtraction("character", parsed, [], []);
  expect(bound.writes[0]?.action).toBe("insert");
  expect(bound.addedFacts).toEqual([{ kind: "wardrobe", subject: "Ada", statement: "A grey coat." }]);
  expect(bound.contradiction).toBeNull();
});

test("four ranked props keep the three lowest ranks", () => {
  const parsed = parseExtractBlocks(
    "prop",
    [
      "Prop: Seal",
      "Type: wax",
      "Description: A red wax seal.",
      "Rank: 4",
      "",
      "Prop: Lamp",
      "Type: light",
      "Description: A brass lamp.",
      "Rank: 1",
      "",
      "Prop: Letter",
      "Type: paper",
      "Description: A folded letter.",
      "Rank: 3",
      "",
      "Prop: Key",
      "Type: metal",
      "Description: An iron key.",
      "Rank: 2",
    ].join("\n"),
  );
  expect(parsed.map((block) => ("name" in block ? block.name : ""))).toEqual(["Lamp", "Key", "Letter"]);
});

test("the same place and time reuse the scene", () => {
  const parsed = parseExtractBlocks(
    "scene",
    [
      "Scene: Room",
      "Time: Dusk",
      "Description: An empty stone room.",
      "Lighting: Low sun.",
    ].join("\n"),
  );
  const bound = bindExtraction(
    "scene",
    parsed,
    [
      {
        id: "scene-1",
        kind: "scene",
        name: "room  ·  dusk",
        facts: { location: "room", time: "dusk" },
        deletedAt: null,
      },
    ],
    [],
  );
  expect(bound.writes).toEqual([
    {
      action: "update",
      assetId: "scene-1",
      kind: "scene",
      name: "room  ·  dusk",
      facts: {
        location: "Room",
        time: "Dusk",
        description: "An empty stone room.",
        lighting: "Low sun.",
      },
    },
  ]);
  expect(bound.addedFacts).toEqual([]);
  expect(storedSceneName("Room", "Dusk")).toBe("Room \u00B7 Dusk");
});
