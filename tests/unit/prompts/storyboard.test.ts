import { expect, test } from "vitest";
import { buildShotPrompt, buildStoryboardPrompt, buildTransitionPrompt } from "../../../src/lib/prompts/build";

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
  expect(packed).toContain("\nPlate: scene\n");
  expect(packed).toContain("\nJoin: cut\n");
  expect(packed).toContain("A segment with no spoken line is B-roll.");
  expect(packed).toContain("Plate: scene, city, or prop.");
  expect(packed).toContain("Plate city is a picture of that city with no people and no room.");
  expect(packed).toContain("Plate prop is the object already in the prop list.");
  expect(packed).toContain("A dissolve or a match cut is its own segment and names the pictures it joins.");
  expect(packed).toContain("Add no city, no journey, and no plate the script does not show.");
  expect(packed).toContain("A cut is the gap between segments. Do not write a segment for a cut.");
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

test("a transition prompt names the outgoing picture and the incoming picture", () => {
  const prompt = buildTransitionPrompt("Traffic fills the road.", "The gate is closed.");
  expect(prompt).toBe("Traffic fills the road. into The gate is closed.");
  expect(prompt).not.toContain("Kano");
  expect(buildTransitionPrompt("   ", "The gate is closed.")).toBe("");
  expect(buildTransitionPrompt("Traffic fills the road.", "   ")).toBe("");
});
