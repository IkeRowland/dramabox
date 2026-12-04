import type { Fact, FactKind } from "../domain/fact";
import { coveringFactInstruction, factLine, spanCoversScene } from "./span";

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
  "Dialogue is CharacterName: (state) line. A voice from outside the scene is Name (V.O.): line. A voice outside the frame is Name (O.S.): line. A voice on a call is Name (phone): line. A performance word may follow the mark. Thought stays an action.",
  "Turn inner thought into an action, an expression, or a narration line.",
  "Each scene plays for about 30 to 60 seconds.",
  "Keep the plot and the character relationships in the raw text.",
  "Split long prose into short scenes.",
  "A character keeps one way of speaking.",
  "Add no scene, reversal, humiliation, or rescue that the raw text does not contain.",
].join("\n");

export type SpeechCharacter = {
  name: string;
  speechNote: string;
  speechSample: string;
};

function labeled(label: string, value: string): string {
  const text = value.trim();
  if (text === "") return `${label}:`;
  return `${label}: ${text}`;
}

function speechSection(characters: readonly SpeechCharacter[] | null | undefined): string {
  if (!characters || characters.length === 0) return "";
  const blocks = characters
    .map((character) => ({
      name: character.name.trim(),
      note: character.speechNote.trim(),
      sample: character.speechSample.trim(),
    }))
    .filter((character) => character.note !== "" || character.sample !== "")
    .sort((left, right) => (left.name < right.name ? -1 : right.name < left.name ? 1 : 0))
    .map((character) =>
      [labeled("Speech", character.name), labeled("Note", character.note), labeled("Sample", character.sample)].join(
        "\n",
      ),
    );
  return blocks.join("\n\n");
}

export type RewritePromptContext = {
  worldRules?: string | null;
  styleNever?: string | null;
};

const storyRuleInstruction =
  "Do not break a story rule. Do not copy these rules into a visual style.";

function storyRulesBlock(worldRules: string | null | undefined): string {
  const rules = typeof worldRules === "string" ? worldRules.trim() : "";
  if (rules === "") return "";
  return `\n\nStory rules:\n${rules}\n${storyRuleInstruction}`;
}

export function rewritePrompt(
  rawText: string,
  facts: readonly Fact[],
  packBody?: string | null,
  plan?: { targetSeconds: number; beats: readonly string[] } | null,
  sceneNumber?: string | null,
  characters?: readonly SpeechCharacter[] | null,
  context?: RewritePromptContext | null,
): string {
  const covering = sortFacts(facts.filter((fact) => spanCoversScene(fact, sceneNumber)));
  const pack = typeof packBody === "string" ? packBody.trim() : "";
  const format = pack === "" ? shootingScriptFor(plan) : `${pack}\n\n${shootingScriptFor(plan)}`;
  const speech = speechSection(characters);
  const story = speech === "" ? `${format}\n\n${rawText}` : `${format}\n\n${rawText}\n\n${speech}`;
  const rules = storyRulesBlock(context?.worldRules);
  if (covering.length === 0) return `${story}${rules}`;
  return `${story}\n\nStill true, do not contradict:\n${covering.map((fact) => factLine(fact)).join("\n")}\n${coveringFactInstruction}${rules}`;
}

const varyLengthLine =
  "Scenes may be short or long. Together they play for about the stated length. Add no beat the list does not contain.";

function shootingScriptFor(
  plan?: { targetSeconds: number; beats: readonly string[] } | null,
): string {
  if (!plan || !Number.isInteger(plan.targetSeconds) || plan.targetSeconds <= 0) {
    return shootingScriptFormat;
  }
  const beats = plan.beats.map((beat) => beat.trim()).filter((beat) => beat !== "");
  if (beats.length === 0) return shootingScriptFormat;
  const format = shootingScriptFormat
    .split("\n")
    .filter((line) => line !== "Each scene plays for about 30 to 60 seconds.")
    .concat(varyLengthLine)
    .join("\n");
  return `${format}\n\nLength: ${plan.targetSeconds}\n${beats.map((beat) => `Beat: ${beat}`).join("\n")}`;
}
