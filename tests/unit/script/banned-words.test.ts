import { expect, test } from "vitest";
import {
  bannedWordBlockMessage,
  bannedWordReplacementNotice,
} from "../../../src/lib/script/banned-words";

test("a replacement notice names each pair once, in order, with no dash", () => {
  expect(bannedWordReplacementNotice([])).toBeNull();
  const one = bannedWordReplacementNotice([{ word: "cat", replacement: "feline" }]);
  expect(one).toBe("Replaced the banned word cat with feline.");
  const two = bannedWordReplacementNotice([
    { word: "cat", replacement: "feline" },
    { word: "dog", replacement: "hound" },
  ]);
  expect(two).toBe(
    "Replaced the banned word cat with feline. Replaced the banned word dog with hound.",
  );
  expect(one).not.toContain("\u2014");
  expect(one).not.toContain("\u2013");
  expect(two).not.toContain("\u2014");
  expect(two).not.toContain("\u2013");
});

test("a block sentence names the word and has no dash", () => {
  const sentence = bannedWordBlockMessage("cat");
  expect(sentence).toBe("cat is banned. Rephrase it and save again.");
  expect(sentence).not.toContain("\u2014");
  expect(sentence).not.toContain("\u2013");
});
