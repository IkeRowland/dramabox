export const rawTitle = "Raw content";
export const rewriteTitle = "AI rewrite";

export const rawPlaceholder = "Paste or upload a novel, an outline, or shot notes.";
export const rewriteEmptySentence = "The rewrite turns this draft into a shooting script.";

export const rawEmptyStatus = "Raw content has no text yet.";

export const skipRewriteLabel = "Skip rewrite";
export const rewriteAgainLabel = "Rewrite again";
export const startRewriteLabel = "Start Rewrite";
export const rewriteRunningStatus = "Rewrite is running.";
export const rewriteRecoverStatus = "Recover the rewrite before starting another.";
export const recoverRewriteLabel = "Recover";

export const lockLabel = "Lock";
export const unlockLabel = "Unlock";
export const confirmLockLabel = "Confirm and lock";
export const confirmUnlockLabel = "Unlock and clear approvals";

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

export const rawAutosaveDelayMs = 800;

export const skipRewriteCopiedStatus = "Raw text was copied into the script.";

export type SavedStateWord = "Saving" | "Saved" | "Unsaved";

export function rawSavedStateWord(input: {
  draft: string;
  savedRawText: string;
  inFlight: boolean;
}): SavedStateWord {
  if (input.inFlight) return "Saving";
  if (input.draft === input.savedRawText) return "Saved";
  return "Unsaved";
}

export function skipRewriteEnabled(input: {
  savedState: SavedStateWord;
  savedRawText: string;
}): boolean {
  return input.savedState === "Saved" && input.savedRawText.trim() !== "";
}
