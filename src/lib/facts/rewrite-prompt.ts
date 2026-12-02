import type { Fact, FactKind } from "../domain/fact";

const kindRank: Record<FactKind, number> = {
  motive: 0,
  wardrobe: 1,
  prop: 2,
  event: 3,
};

export function compareFacts(left: Fact, right: Fact): number {
  const byKind = kindRank[left.kind] - kindRank[right.kind];
  if (byKind !== 0) return byKind;
  if (left.subject !== right.subject) return left.subject < right.subject ? -1 : 1;
  if (left.statement !== right.statement) return left.statement < right.statement ? -1 : 1;
  if (left.id !== right.id) return left.id < right.id ? -1 : 1;
  return 0;
}

export function sortFacts(facts: readonly Fact[]): Fact[] {
  return [...facts].sort(compareFacts);
}

export function rewritePrompt(
  rawText: string,
  facts: readonly Fact[],
  packBody?: string | null,
): string {
  const stillTrue = sortFacts(facts.filter((fact) => fact.stillTrue));
  const story =
    stillTrue.length === 0
      ? rawText
      : `${rawText}\n\nStill true, do not contradict:\n${stillTrue
          .map((fact) => `${fact.kind}: ${fact.subject}: ${fact.statement}`)
          .join("\n")}`;
  const pack = typeof packBody === "string" ? packBody.trim() : "";
  if (pack === "") return story;
  return `${pack}\n\n${story}`;
}
