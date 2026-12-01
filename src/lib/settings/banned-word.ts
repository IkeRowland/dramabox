export function normalizeBannedWord(
  word: string,
  replacement: string,
): { word: string; replacement: string | null } | null {
  const trimmedWord = word.trim();
  if (trimmedWord === "") return null;

  const trimmedReplacement = replacement.trim();
  return {
    word: trimmedWord,
    replacement: trimmedReplacement === "" ? null : trimmedReplacement,
  };
}
