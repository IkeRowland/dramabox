export type BannedWordPair = {
  word: string;
  replacement: string;
};

export function bannedWordReplacementNotice(pairs: readonly BannedWordPair[]): string | null {
  if (pairs.length === 0) return null;
  return pairs
    .map((pair) => `Replaced the banned word ${pair.word} with ${pair.replacement}.`)
    .join(" ");
}

export function bannedWordBlockMessage(word: string): string {
  return `${word} is banned. Rephrase it and save again.`;
}
