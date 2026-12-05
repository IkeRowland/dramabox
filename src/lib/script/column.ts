export const scriptTitle = "Script";

export const rewriteEmptySentence = "The rewrite turns this draft into a shooting script.";

export const rewriteAgainLabel = "Rewrite";
export const rewriteRunningStatus = "Rewrite is running.";
export const rewriteRecoverStatus = "Recover the rewrite before starting another.";
export const recoverRewriteLabel = "Recover";

export const lockLabel = "Lock";
export const unlockLabel = "Unlock";
export const confirmLockLabel = "Confirm and lock";
export const confirmUnlockLabel = "Unlock and clear approvals";

export const scriptActionDisabledSuffix = " is unavailable until a rewrite can run.";

export function columnTitle(): string {
  return scriptTitle;
}

export function columnPlaceholder(): string {
  return rewriteEmptySentence;
}

export function characterCount(text: string): number {
  return Array.from(text).length;
}

export function characterCountLabel(text: string): string {
  const count = characterCount(text);
  return count === 1 ? "1 character" : `${count} characters`;
}

export function scriptActionDisabledName(label: string): string {
  return `${label}${scriptActionDisabledSuffix}`;
}

export const rawAutosaveDelayMs = 800;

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
