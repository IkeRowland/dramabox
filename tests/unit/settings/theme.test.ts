import { expect, test } from "vitest";
import { isThemeChoice } from "../../../src/lib/settings/theme";

test("isThemeChoice accepts light, dark, and system", () => {
  expect(isThemeChoice("light")).toBe(true);
  expect(isThemeChoice("dark")).toBe(true);
  expect(isThemeChoice("system")).toBe(true);
});

test("isThemeChoice rejects any other string", () => {
  expect(isThemeChoice("")).toBe(false);
  expect(isThemeChoice("Light")).toBe(false);
  expect(isThemeChoice("sepia")).toBe(false);
  expect(isThemeChoice("dark ")).toBe(false);
});
