export const rawTitle = "Raw content";
export const rewriteTitle = "AI rewrite";

export const rawPlaceholder = "Paste a novel, an outline, or shot notes.";
export const rewriteEmptySentence = "The rewrite turns this draft into a shooting script.";

export const rawEmptyStatus = "Raw content has no text yet.";

export const skipRewriteLabel = "Skip rewrite";
export const rewriteAgainLabel = "Rewrite again";

export const scriptActionDisabledSuffix = " is unavailable until a rewrite can run.";

export type ScriptColumnMode = "raw" | "rewrite";

export function columnTitle(mode: ScriptColumnMode): string {
  return mode === "raw" ? rawTitle : rewriteTitle;
}

export function columnPlaceholder(mode: ScriptColumnMode): string {
  return mode === "raw" ? rawPlaceholder : rewriteEmptySentence;
}

export function characterCount(text: string): number {
  return Array.from(text).length;
}

export function characterCountLabel(text: string): string {
  const count = characterCount(text);
  return count === 1 ? "1 character" : `${count} characters`;
}

export function showRawEmptyStatus(text: string): boolean {
  return text.trim() === "";
}

export function scriptActionDisabledName(label: string): string {
  return `${label}${scriptActionDisabledSuffix}`;
}
