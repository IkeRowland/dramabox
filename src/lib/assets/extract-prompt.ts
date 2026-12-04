import type { ExtractKind } from "../domain/job";
import type { Fact } from "../domain/fact";
import { sortFacts } from "../facts/rewrite-prompt";
import { spanCoversScene } from "../facts/span";
import { scriptWithoutOmittedScenes } from "../script/revisions";

const characterFormat = [
  "Extract the characters in this episode's script.",
  "A character stores a name, a role of protagonist, supporting, or extra, an appearance, styling, a speech note, and one sample line.",
  "Appearance covers age impression, face, physique, and bearing.",
  "Write personality as bearing and expression inside the appearance.",
  "A speech note is one sentence about rhythm, formality, and habit.",
  "A sample is one line this person would say.",
  "Leave Note or Sample blank when the script does not show it.",
  "Include anyone with a line or an important action.",
  "Return one block per character, and no other text.",
  "A block is these lines:",
  "Character: Name",
  "Role: protagonist",
  "Appearance: text",
  "Styling: text",
  "Note: text",
  "Sample: text",
  "A parenthetical alias is the name before the parenthesis. Lin Xiaoyu (protagonist) is Lin Xiaoyu.",
  "Do not invent a person the script does not contain.",
].join("\n");

const sceneFormat = [
  "Extract the places in this episode's script.",
  "A scene stores a location, a time of day, a description of the space, and lighting.",
  "The description has no people in it.",
  "The same place at a different time is a different scene.",
  "Return one block per scene, and no other text.",
  "A block is these lines:",
  "Scene: Location",
  "Time: Dusk",
  "Description: text",
  "Lighting: text",
  "Place: the city or town this scene is in.",
  "Light: the daylight or night light of that city.",
  "Ground: the street, soil, or roofs that separate it from another city.",
  "Movement: how people and traffic move there.",
  "Distinguish: one line that keeps this city from being filmed as another.",
  "Site: the home or the public building this room or facade belongs to.",
  "Kind: home or public.",
  "Materials: the surfaces, colors, and objects this site repeats inside and outside.",
  "Condition: how kept or how worn this site is.",
  "Side: interior or exterior, from INT or EXT when the heading has it.",
  "One person's rooms and gate share a site. Another person's home is a different site.",
  "Do not give two sites the same materials.",
  "Use Place: unplaced when the script says back home or the capital and more than one city is already possible.",
  "Do not invent a city the script does not name or clearly imply.",
  "A city is not a visual style.",
  "Do not invent a place the script does not contain.",
].join("\n");

const propFormat = [
  "Extract the props in this episode's script.",
  "Store a prop only when removing it would change the plot and a later shot needs a fixed picture of it.",
  "Store at most three, ranked by how much they turn the plot.",
  "A cup, a phone, furniture, and clothing are not props.",
  "Zero props is a valid result.",
  "A prop stores a name, a type, and a physical description.",
  "The description does not state the plot use.",
  "Return one block per prop, and no other text. Return no block when there are none.",
  "A block is these lines:",
  "Prop: Name",
  "Type: text",
  "Description: text",
  "Rank: 1",
  "Do not invent an object the script does not contain.",
].join("\n");

const formatBlocks: Record<ExtractKind, string> = {
  character: characterFormat,
  scene: sceneFormat,
  prop: propFormat,
};

function compareTrimmed(left: string, right: string): number {
  if (left < right) return -1;
  if (right < left) return 1;
  return 0;
}

export function extractPrompt(
  kind: ExtractKind,
  script: string,
  existingNames: readonly string[],
  facts: readonly Fact[],
  sceneNumber?: string | null,
): string {
  const names = existingNames.map((name) => name.trim()).filter((name) => name !== "").sort(compareTrimmed);
  const still = sortFacts(
    facts.filter(
      (fact) =>
        (fact.kind === "wardrobe" || fact.kind === "prop") && spanCoversScene(fact, sceneNumber),
    ),
  );
  const parts = [formatBlocks[kind]];
  if (names.length > 0) {
    parts.push(`Already in this project:\n${names.join("\n")}`);
  }
  if (still.length > 0) {
    parts.push(
      `Still true, do not contradict:\n${still
        .map((fact) => `${fact.kind}: ${fact.subject}: ${fact.statement}`)
        .join("\n")}`,
    );
  }
  parts.push(scriptWithoutOmittedScenes(script));
  return parts.join("\n\n");
}
