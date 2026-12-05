import { libraryFieldMessage } from "./library-edit";
import { emptyField, outOfDatePrompt } from "./production";
import { storeAssetPrompt } from "../prompts/build";

export const missingFragmentMessage = "The project has no visual-style fragment.";

export type ClearedPrompt = { prompt: ""; promptStale: true };
export type KeptPrompt = { prompt: string; promptStale: false };

function factText(facts: Readonly<Record<string, string>>, key: string): string {
  const value = facts[key];
  return typeof value === "string" ? value.trim() : "";
}

export function promptAfterFactChange(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
): ClearedPrompt | null {
  const changed = Object.keys(after).some((key) => factText(before, key) !== factText(after, key));
  if (!changed) return null;
  return { prompt: "", promptStale: true };
}

export function promptAfterEdit(fragment: string, editedText: string): KeptPrompt | { error: string } {
  const style = fragment.trim();
  const text = editedText.trim();
  if (style === "") return { error: missingFragmentMessage };
  if (text === "") return { error: libraryFieldMessage };
  if (text.startsWith(style)) return { prompt: text, promptStale: false };
  const stored = storeAssetPrompt(style, text);
  if (!stored) return { error: missingFragmentMessage };
  return { prompt: stored, promptStale: false };
}

export function shownStoredPrompt(prompt: string, promptStale: boolean): string {
  if (promptStale) return outOfDatePrompt;
  if (prompt.trim() === "") return emptyField;
  return prompt;
}
