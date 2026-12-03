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

const shootingScriptFormat = [
  "Write a shooting script of scene headings, action paragraphs, and dialogue.",
  "A heading is ## S01 | INT · Location | Dusk or the same shape with EXT.",
  "Scene numbers start at S01 and rise by one with no gaps.",
  "The time of day is a specific period, such as dusk or late night.",
  "Action is what a viewer can see.",
  "Write no shot size, angle, or camera move.",
  "Dialogue is CharacterName: (state) line.",
  "Turn inner thought into an action, an expression, or a narration line.",
  "Each scene plays for about 30 to 60 seconds.",
  "Keep the plot and the character relationships in the raw text.",
  "Split long prose into short scenes.",
  "A character keeps one way of speaking.",
  "Add no scene, reversal, humiliation, or rescue that the raw text does not contain.",
].join("\n");

export function rewritePrompt(
  rawText: string,
  facts: readonly Fact[],
  packBody?: string | null,
): string {
  const stillTrue = sortFacts(facts.filter((fact) => fact.stillTrue));
  const pack = typeof packBody === "string" ? packBody.trim() : "";
  const format = pack === "" ? shootingScriptFormat : `${pack}\n\n${shootingScriptFormat}`;
  const story = `${format}\n\n${rawText}`;
  if (stillTrue.length === 0) return story;
  return `${story}\n\nStill true, do not contradict:\n${stillTrue
    .map((fact) => `${fact.kind}: ${fact.subject}: ${fact.statement}`)
    .join("\n")}`;
}
