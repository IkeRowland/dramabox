import type { ThemeChoice } from "../domain/organization";

const themeChoices: readonly ThemeChoice[] = ["light", "dark", "system"];

export function isThemeChoice(value: string): value is ThemeChoice {
  return themeChoices.includes(value as ThemeChoice);
}
