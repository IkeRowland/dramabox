import { expect, test } from "vitest";
import { normalizeBannedWord } from "../../../src/lib/settings/banned-word";

test("a trimmed word is kept and surrounding spaces are removed", () => {
  expect(normalizeBannedWord("  cat  ", "  feline  ")).toEqual({
    word: "cat",
    replacement: "feline",
  });
});

test("a blank word returns null", () => {
  expect(normalizeBannedWord("   ", "feline")).toBeNull();
  expect(normalizeBannedWord("", "feline")).toBeNull();
});

test("a blank replacement becomes null", () => {
  expect(normalizeBannedWord("cat", "   ")).toEqual({
    word: "cat",
    replacement: null,
  });
  expect(normalizeBannedWord("  cat  ", "")).toEqual({
    word: "cat",
    replacement: null,
  });
});
