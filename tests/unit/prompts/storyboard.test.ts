import { expect, test } from "vitest";
import { buildShotPrompt, buildStoryboardPrompt } from "../../../src/lib/prompts/build";

const script = "We leave tonight.";
const scene = "Office \u00B7 Dusk";
const firstPicture = "Lin Xiaoyu stands by the door.";
const secondPicture = "The letter is on the table.";
const firstDescription = `Sub-shot 1. ${firstPicture}\nSub-shot 2. ${secondPicture}`;

test("the storyboard request starts with the pack and keeps the format", () => {
  const packed = buildStoryboardPrompt(script, ["Lin Xiaoyu"], [scene], ["Letter"], "House style.");
  expect(packed.startsWith("House style.")).toBe(true);
  expect(packed).toContain("2.5 words a second");
  expect(packed).toContain("150 words");
  expect(packed).toContain("Cut: reverse");
  expect(packed).toContain("Lin Xiaoyu");
  expect(packed).toContain(scene);
  expect(packed).toContain("Letter");
  expect(packed).toContain("8 to 15 seconds");
  expect(packed).not.toContain("Ink wash");

  const empty = buildStoryboardPrompt(script, ["Lin Xiaoyu"], [scene], ["Letter"], "");
  expect(empty.startsWith("Break this locked script")).toBe(true);
  const blank = buildStoryboardPrompt(script, ["Lin Xiaoyu"], [scene], ["Letter"], "   ");
  expect(blank.startsWith("Break this locked script")).toBe(true);
});

test("video prompt lines meet and stay a view of the picture", () => {
  const prompt = buildShotPrompt(firstDescription, 12000, ["Lin Xiaoyu"], scene, ["Letter"]);
  const lines = prompt.split("\n");
  expect(lines).toHaveLength(4);
  expect(lines.map((line) => line.slice(0, line.indexOf(" ")))).toEqual(["0-3", "3-6", "6-9", "9-12"]);
  expect(lines[0]).toContain(firstPicture);
  expect(lines[1]).toContain(firstPicture);
  expect(lines[2]).toContain(secondPicture);
  expect(lines[3]).toContain(secondPicture);
  expect(lines[0].startsWith(`0-3 @Lin Xiaoyu @${scene} @Letter.`)).toBe(true);
  expect(prompt).not.toContain("We leave tonight.");
  expect(prompt).not.toContain("House style.");
  expect(prompt).not.toContain("Ghost");
  let cursor = 0;
  for (const line of lines) {
    const match = /^(\d+)-(\d+)\s/.exec(line);
    expect(match).not.toBeNull();
    expect(Number(match?.[1])).toBe(cursor);
    cursor = Number(match?.[2]);
  }
  expect(cursor).toBe(12);

  const short = buildShotPrompt(
    "Sub-shot 1. First picture.\nSub-shot 2. Second picture.",
    8000,
    ["Lin Xiaoyu"],
    scene,
    ["Letter"],
  );
  const shortLines = short.split("\n");
  expect(shortLines).toHaveLength(3);
  expect(shortLines[0].startsWith("0-3")).toBe(true);
  expect(shortLines[0]).toContain("First picture.");
  expect(shortLines[1].startsWith("3-6")).toBe(true);
  expect(shortLines[1]).toContain("First picture.");
  expect(shortLines[2].startsWith("6-8 ")).toBe(true);
  expect(shortLines[2]).toContain("Second picture.");
});
