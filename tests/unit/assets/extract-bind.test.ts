import { expect, test } from "vitest";
import {
  bindExtraction,
  canonicalName,
  parseExtractBlocks,
  sceneSide,
  storedSceneName,
} from "../../../src/lib/assets/extract-bind";
import type { Fact } from "../../../src/lib/domain/fact";

function fact(
  partial: Pick<Fact, "kind" | "subject" | "statement" | "stillTrue"> &
    Partial<Pick<Fact, "fromScene" | "untilScene">>,
): Fact {
  const fromScene = partial.fromScene ?? "S01";
  const untilScene =
    partial.untilScene === undefined ? (partial.stillTrue ? null : fromScene) : partial.untilScene;
  return {
    id: `${partial.kind}-${partial.stillTrue}-${partial.subject}`,
    episodeId: "episode-1",
    sourceEpisodeId: "episode-1",
    ...partial,
    fromScene,
    untilScene,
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
        speech_note: "",
        speech_sample: "",
      },
    },
  ]);
  expect(bound.contradiction).toBeNull();
  expect(coat.statement).toBe("Ada wears a grey coat.");
  expect(coat.stillTrue).toBe(true);
});

test("a character sample is stored and a four-line block leaves speech empty", () => {
  const parsed = parseExtractBlocks(
    "character",
    [
      "Character: Ada",
      "Role: protagonist",
      "Appearance: A young woman with black hair and a lean build.",
      "Styling: A grey coat.",
      "Note: Short sentences.",
      "Sample: I said leave it.",
      "",
      "Character: Bea",
      "Role: supporting",
      "Appearance: A young woman with black hair and a lean build.",
      "Styling: A grey coat.",
    ].join("\n"),
  );
  const bound = bindExtraction("character", parsed, [], []);
  expect(bound.writes.map((write) => write.facts.speech_sample)).toEqual(["I said leave it.", ""]);
  expect(bound.writes.map((write) => write.facts.speech_note)).toEqual(["Short sentences.", ""]);
  expect(bound.writes[0]?.facts.speech_sample).toBe("I said leave it.");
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

function sceneBlock(fields: {
  location?: string;
  time?: string;
  description?: string;
  site?: string;
  kind?: string;
  materials?: string;
  sideLine?: string;
}): string {
  return [
    `Scene: ${fields.location ?? "Room"}`,
    `Time: ${fields.time ?? "Dusk"}`,
    `Description: ${fields.description ?? "An empty stone room."}`,
    "Lighting: Low sun.",
    "Place: Lagos",
    "Light: hard noon",
    "Ground: red dust",
    "Movement: people walk",
    "Distinguish: the lagoon stays",
    `Site: ${fields.site ?? "Ada's home"}`,
    `Kind: ${fields.kind ?? "home"}`,
    `Materials: ${fields.materials ?? "white walls"}`,
    "Condition: kept",
    `Side: ${fields.sideLine ?? "interior"}`,
  ].join("\n");
}

test("the same place and time reuse the scene", () => {
  const parsed = parseExtractBlocks("scene", sceneBlock({}));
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
        place: "Lagos",
        light: "hard noon",
        ground: "red dust",
        movement: "people walk",
        distinguish: "the lagoon stays",
        site: "Ada's home",
        kind: "home",
        materials: "white walls",
        condition: "kept",
        side: "",
      },
    },
  ]);
  expect(bound.addedFacts).toEqual([]);
  expect(storedSceneName("Room", "Dusk")).toBe("Room \u00B7 Dusk");
});

test("a heading token sets the side, and a shared site name stays on both rooms", () => {
  expect(sceneSide("INT. The gate", "An empty gate.")).toBe("interior");
  expect(sceneSide("EXT. Mary's compound", "The frontage is empty.")).toBe("exterior");
  expect(sceneSide("Mary's parlor", "The room is empty.")).toBe("interior");
  expect(sceneSide("The kitchen", "Cooking continues.")).toBe("interior");
  expect(sceneSide("The lane", "A compound yard.")).toBe("exterior");
  expect(sceneSide("Mary's parlor gate", "The room is empty.")).toBeNull();
  expect(sceneSide("The hall", "An empty stone room.")).toBeNull();

  const parsed = parseExtractBlocks(
    "scene",
    [
      sceneBlock({
        location: "INT. Mary's parlor",
        time: "Day",
        description: "An empty parlor.",
        site: "Mary's home",
        materials: "teak panels",
      }),
      "",
      sceneBlock({
        location: "EXT. Mary's gate",
        time: "Day",
        description: "An empty gate.",
        site: "mary's home",
        materials: "teak panels",
        sideLine: "interior",
      }),
      "",
      sceneBlock({
        location: "INT. Mary's parlor",
        time: "Night",
        description: "An empty parlor.",
        site: "Mary's home",
        materials: "paint that must not replace",
      }),
      "",
      sceneBlock({
        location: "The parlor gate",
        time: "Day",
        description: "Both readings fit.",
        site: "Ada's flat",
        kind: "castle",
      }),
    ].join("\n"),
  );
  expect(parsed.map((block) => ("location" in block ? `${block.location}|${block.side}` : ""))).toEqual([
    "INT. Mary's parlor|interior",
    "EXT. Mary's gate|exterior",
    "INT. Mary's parlor|interior",
  ]);
  const bound = bindExtraction("scene", parsed, [], []);
  expect(bound.writes.map((write) => write.facts.site)).toEqual(["Mary's home", "mary's home", "Mary's home"]);
  expect(bound.writes.map((write) => write.facts.side)).toEqual(["interior", "exterior", "interior"]);
  expect(bound.writes[1]?.facts.side).toBe("exterior");
  expect(bound.writes.map((write) => `${write.facts.location}|${write.facts.time}`)).toEqual([
    "INT. Mary's parlor|Day",
    "EXT. Mary's gate|Day",
    "INT. Mary's parlor|Night",
  ]);
});

test("a scene with no materials still binds, and the materials stay empty", () => {
  const parsed = parseExtractBlocks("scene", sceneBlock({ materials: "" }));
  expect(parsed).toHaveLength(1);
  const bound = bindExtraction("scene", parsed, [], []);
  expect(bound.writes[0]?.facts.materials).toBe("");
  expect(bound.writes[0]?.facts.condition).toBe("kept");
  expect(bound.writes[0]?.facts.place).toBe("Lagos");
});
