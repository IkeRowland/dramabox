import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { buildShotPrompt } from "../../../src/lib/prompts/build";
import { parseDialogueLine } from "../../../src/lib/script/dialogue";
import { parseStoryboard } from "../../../src/lib/shots/storyboard";

const script = "We leave tonight.";
const sceneName = "Office \u00B7 Dusk";
const characters = [{ id: "char-lin", name: "Lin Xiaoyu" }];
const scenes = [{ id: "scene-office", name: sceneName }];
const props = [{ id: "prop-letter", name: "Letter" }];
const firstPicture = "Lin Xiaoyu stands by the door.";
const secondPicture = "The letter is on the table.";
const thirdPicture = "The other side of the door.";
const fourthPicture = "The door stays shut.";

function model(cut: string): string {
  return [
    "Segment: 1",
    `Scene: ${sceneName}`,
    "Characters: Lin Xiaoyu, Ghost",
    "Props: Letter",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 12",
    "Atmosphere: The room is still.",
    "Sub-shot: 1",
    `Picture: ${firstPicture}`,
    "Sub-shot: 2",
    `Picture: ${secondPicture}`,
    'Line: Lin Xiaoyu says: "We leave tonight."',
    'Line: Lin Xiaoyu says: "We leave tomorrow."',
    'Line: Lin Xiaoyu says: "We leave tonight." Ada hears it.',
    `Cut: ${cut}`,
    "Sub-shot: 3",
    `Picture: ${thirdPicture}`,
    "Sub-shot: 4",
    `Picture: ${fourthPicture}`,
    "Segment: 2",
    `Scene: ${sceneName}`,
    "Characters: Lin Xiaoyu",
    "Props: Letter",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 4",
    "Atmosphere: Gone.",
    "Sub-shot: 1",
    "Picture: One.",
    "Sub-shot: 2",
    "Picture: Two.",
  ].join("\n");
}

test("a reverse inside one block becomes two segments and drops the invented line", () => {
  const segments = parseStoryboard(model("reverse"), script, characters, scenes, props);
  expect(segments).toHaveLength(2);
  for (const segment of segments) {
    expect(segment.characterAssetIds).toEqual(["char-lin"]);
    expect(segment.sceneAssetId).toBe("scene-office");
    expect(segment.propAssetIds).toEqual(["prop-letter"]);
    expect(JSON.stringify(segment)).not.toContain("Ghost");
  }
  expect(segments[0].description).toContain(firstPicture);
  expect(segments[0].description).toContain(secondPicture);
  expect(segments[0].description).not.toContain(thirdPicture);
  expect(segments[1].description).toContain(thirdPicture);
  expect(segments[1].description).toContain(fourthPicture);
  expect(segments[1].description).not.toContain(firstPicture);
  expect(segments[0].lines).toEqual([
    { speakerAssetId: "char-lin", text: "We leave tonight.", delivery: "on_camera" },
  ]);
  expect(segments[1].lines).toEqual([]);
  expect(JSON.stringify(segments)).not.toContain("We leave tomorrow.");
  expect(JSON.stringify(segments)).not.toContain("Ada");

  const closeUp = parseStoryboard(model("close-up"), script, characters, scenes, props);
  expect(closeUp).toHaveLength(2);

  const prompt = buildShotPrompt(
    segments[0].description,
    segments[0].durationMs,
    ["Lin Xiaoyu"],
    sceneName,
    ["Letter"],
  );
  const lines = prompt.split("\n");
  expect(lines.map((line) => line.slice(0, line.indexOf(" ")))).toEqual(["0-3", "3-6", "6-9", "9-12"]);
  expect(lines[0]).toContain(firstPicture);
  expect(lines[1]).toContain(firstPicture);
  expect(lines[2]).toContain(secondPicture);
  expect(lines[3]).toContain(secondPicture);
  expect(lines[0].startsWith(`0-3 @Lin Xiaoyu @${sceneName} @Letter.`)).toBe(true);
  expect(prompt).not.toContain("We leave tonight.");
  expect(prompt).not.toContain("House style.");
  expect(prompt).not.toContain("Ghost");
  let cursor = 0;
  for (const line of lines) {
    const match = /^(\d+)-(\d+)\s/.exec(line);
    expect(Number(match?.[1])).toBe(cursor);
    cursor = Number(match?.[2]);
  }
  expect(cursor).toBe(12);
});

test("silent city plates, spoken lines, prop plates, and joins keep their coverage", () => {
  const coverageScript = "We leave tonight. The gate is shut.";
  const market = "Market \u00B7 Day";
  const gate = "Gate \u00B7 Day";
  const characters = [{ id: "char-ada", name: "Ada" }];
  const scenes = [
    { id: "scene-market", name: market, placeName: "Lagos" },
    { id: "scene-gate", name: gate, placeName: "Abuja" },
  ];
  const props = [{ id: "prop-letter", name: "Letter" }];
  const pictures = ["Sub-shot: 1", "Picture: First picture.", "Sub-shot: 2", "Picture: Second picture."];
  const text = [
    "Segment: 1",
    "Scene: Lagos",
    "Plate: city",
    "Characters: Ada",
    "Props: none",
    "Shot type: wide",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 10",
    "Atmosphere: Quiet.",
    ...pictures.map((line) => (line.startsWith("Picture:") ? "Picture: Traffic fills the road." : line)),
    "Join: cut",
    "Segment: 2",
    `Scene: ${market}`,
    "Plate: scene",
    "Characters: Ada",
    "Props: none",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 12",
    "Atmosphere: Loud.",
    "Sub-shot: 1",
    "Picture: Ada stands in the market.",
    "Sub-shot: 2",
    "Picture: Ada looks down the road.",
    'Line: Ada says: "We leave tonight."',
    "Join: cut",
    "Segment: 3",
    "Scene: Kano",
    "Plate: city",
    "Characters: Ada",
    "Props: none",
    "Shot type: wide",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 10",
    "Atmosphere: Gone.",
    "Sub-shot: 1",
    "Picture: A street in Kano.",
    "Sub-shot: 2",
    "Picture: The street stays empty.",
    "Join: cut",
    "Segment: 4",
    `Scene: ${market}`,
    "Plate: scene",
    "Characters: Ada",
    "Props: none",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 8",
    "Atmosphere: Soft.",
    "Sub-shot: 1",
    "Picture: The market fades.",
    "Sub-shot: 2",
    "Picture: The gate appears.",
    "Join: match",
    "Segment: 5",
    `Scene: ${gate}`,
    "Plate: scene",
    "Characters: Ada",
    "Props: none",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 12",
    "Atmosphere: Still.",
    "Sub-shot: 1",
    "Picture: Ada stands at the gate.",
    "Sub-shot: 2",
    "Picture: The gate stays shut.",
    'Line: Ada says: "The gate is shut."',
    "Join: cut",
    "Segment: 6",
    `Scene: ${market}`,
    "Plate: prop",
    "Characters: Ada",
    "Props: Letter",
    "Shot type: close",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 10",
    "Atmosphere: Near.",
    "Sub-shot: 1",
    "Picture: The letter fills the frame.",
    "Sub-shot: 2",
    "Picture: The fold stays sharp.",
    "Join: cut",
    "Segment: 7",
    `Scene: ${market}`,
    "Plate: scene",
    "Characters: Ada",
    "Props: none",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 10",
    "Atmosphere: Lost.",
    "Sub-shot: 1",
    "Picture: A hand points.",
    "Sub-shot: 2",
    "Picture: The hand drops.",
    'Line: Ada says: "We leave tonight."',
    "Join: Shot 9",
  ].join("\n");

  const segments = parseStoryboard(text, coverageScript, characters, scenes, props);
  expect(segments).toHaveLength(6);
  expect(segments.map((segment) => segment.coverage)).toEqual([
    "broll",
    "dialogue",
    "transition",
    "dialogue",
    "broll",
    "broll",
  ]);
  expect(segments.some((segment) => segment.coverage === "bridge")).toBe(false);
  expect(JSON.stringify(segments)).not.toContain("Kano");

  expect(segments[0].plate).toBe("city");
  expect(segments[0].placeName).toBe("Lagos");
  expect(segments[0].sceneAssetId).toBe("");
  expect(segments[0].lines).toEqual([]);
  expect(segments[0].description).toContain("Traffic fills the road.");

  expect(segments[1].coverage).toBe("dialogue");
  expect(segments[1].sceneAssetId).toBe("scene-market");
  expect(segments[1].lines).toEqual([
    { speakerAssetId: "char-ada", text: "We leave tonight.", delivery: "on_camera" },
  ]);

  expect(segments[2].join).toBe("match");
  expect(segments[2].plate).toBe("scene");
  expect(segments[2].placeName).toBeNull();
  expect(segments[2].sceneAssetId).toBe("scene-market");

  expect(segments[3].sceneAssetId).toBe("scene-gate");
  expect(segments[3].lines).toEqual([
    { speakerAssetId: "char-ada", text: "The gate is shut.", delivery: "on_camera" },
  ]);

  expect(segments[4].plate).toBe("prop");
  expect(segments[4].sceneAssetId).toBe("scene-market");
  expect(segments[4].propAssetIds).toEqual(["prop-letter"]);
  expect(segments[4].placeName).toBeNull();

  expect(segments[5].join).toBe("unknown");
  expect(segments[5].lines).toEqual([]);
  expect(segments[5].sceneAssetId).toBe("scene-market");
});

test("voice-over, off-screen, and on-camera marks stay off the video prompt", () => {
  expect(parseDialogueLine("Ada (V.O.): I left.")).toMatchObject({ delivery: "vo", text: "I left." });
  expect(parseDialogueLine("Bola (O.S., angry): Open it.")).toMatchObject({
    delivery: "os",
    performance: "angry",
    text: "Open it.",
  });
  expect(parseDialogueLine("Chidi: Wait.")).toMatchObject({ delivery: "on_camera", text: "Wait." });

  const markedScript = ["Ada (V.O.): I left.", "Bola (O.S., angry): Open it.", "Chidi: Wait."].join("\n");
  const room = "Room \u00B7 Day";
  const cast = [
    { id: "char-ada", name: "Ada" },
    { id: "char-bola", name: "Bola" },
    { id: "char-chidi", name: "Chidi" },
  ];
  const text = [
    "Segment: 1",
    `Scene: ${room}`,
    "Characters: Ada, Bola, Chidi",
    "Props: none",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 12",
    "Atmosphere: The room is still.",
    "Sub-shot: 1",
    "Picture: Ada stands by the window.",
    "Sub-shot: 2",
    "Picture: Bola holds the box.",
    "Sub-shot: 3",
    "Picture: Chidi faces the door.",
    'Line: Ada says: "I left."',
    'Line: Bola says: "Open it."',
    'Line: Chidi says: "Wait."',
    "Plate: scene",
    "Join: cut",
  ].join("\n");
  const segments = parseStoryboard(text, markedScript, cast, [{ id: "scene-room", name: room }], []);
  expect(segments).toHaveLength(1);
  expect(segments[0]?.lines).toEqual([
    { speakerAssetId: "char-ada", text: "I left.", delivery: "vo" },
    { speakerAssetId: "char-bola", text: "Open it.", delivery: "os" },
    { speakerAssetId: "char-chidi", text: "Wait.", delivery: "on_camera" },
  ]);

  const prompt = buildShotPrompt(
    segments[0]?.description ?? "",
    segments[0]?.durationMs ?? 0,
    cast.map((person) => person.name),
    room,
    [],
  );
  expect(prompt).not.toBe("");
  for (const word of ["I left", "Open it", "Wait", "V.O.", "O.S.", "angry", "phone", "on_camera"]) {
    expect(prompt).not.toContain(word);
  }

  const builder = readFileSync("src/lib/prompts/build.ts", "utf8");
  const start = builder.indexOf("export function buildShotPrompt");
  const end = builder.indexOf("const beatPromptLines", start);
  const shotPrompt = builder.slice(start, end);
  expect(shotPrompt).not.toContain("delivery");
  expect(shotPrompt).not.toContain("says:");
});
