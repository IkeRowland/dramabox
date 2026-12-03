import { expect, test } from "vitest";
import { buildShotPrompt } from "../../../src/lib/prompts/build";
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
  expect(segments[0].lines).toEqual([{ speakerAssetId: "char-lin", text: "We leave tonight." }]);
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
