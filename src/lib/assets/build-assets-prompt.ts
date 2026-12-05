import type { ExtractKind } from "../domain/job";
import { scriptWithoutOmittedScenes } from "../script/revisions";

const kindOrder = ["character", "scene", "prop"] as const;

const characterRules = [
  "Extract the characters in this episode's script.",
  "A character stores a name, a role of protagonist, supporting, or extra, an appearance, styling, how they talk, a line they would say, and a picture prompt.",
  "Appearance covers age impression, face, physique, and bearing.",
  "Write personality as bearing and expression inside the appearance.",
  "How they talk is one sentence about pace, warmth, and the words they favor.",
  "A line they would say is one sentence in that voice. Use a line from the script when they speak. Do not add a plot event.",
  "Leave Speech or Sample blank when the script does not show it.",
  "Include anyone with a line or an important action.",
  "The sheet is a front-face close-up of head and shoulders on the left, and three equal-height full-body views on the right, front, side, and back, so a later angle does not invent the unseen side of the face.",
  "The close-up and the three views share one face, one hairstyle, and one set of clothes, in a neutral pose, on a white background, in even light.",
  "Do not describe a second person on a character sheet.",
  "A character block is these lines:",
  "Character: Name",
  "Role: protagonist",
  "Appearance: text",
  "Styling: text",
  "Speech: text",
  "Sample: text",
  "Prompt: text",
  "A parenthetical alias is the name before the parenthesis. Lin Xiaoyu (protagonist) is Lin Xiaoyu.",
  "Do not invent a person the script does not contain.",
].join("\n");

const sceneRules = [
  "Extract the places in this episode's script.",
  "A scene stores a location, a time of day, a description of the space, and lighting.",
  "The description has no people in it.",
  "The same place at a different time is a different scene.",
  "The picture prompt is one passage for a still establishing shot.",
  "State foreground, midground, background, entrances, floor, walls, and where the key dressing sits.",
  "A scene prompt ends by stating the scene is empty.",
  "Describe no person, no readable sign, and nothing in motion.",
  "A scene block is these lines:",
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
  "Prompt: text",
  "One person's rooms and gate share a site. Another person's home is a different site.",
  "Do not give two sites the same materials.",
  "Use Place: unplaced when the script says back home or the capital and more than one city is already possible.",
  "Do not invent a city the script does not name or clearly imply.",
  "A city is not a visual style.",
  "Do not invent a place the script does not contain.",
].join("\n");

const propRules = [
  "Extract the props in this episode's script.",
  "Store a prop only when removing it would change the plot and a later shot needs a fixed picture of it.",
  "Store at most three, ranked by how much they turn the plot.",
  "A cup, a phone, furniture, and clothing are not props.",
  "Zero props is a valid result.",
  "A prop stores a name, a type, and a physical description.",
  "The description does not state the plot use.",
  "A prop prompt states a white background.",
  "The prompt is one passage for that single object, fully in frame, in true proportion, on a white background.",
  "Mention no plot, no person, no hand, and no room.",
  "Return no prop block when there are none.",
  "A prop block is these lines:",
  "Prop: Name",
  "Type: text",
  "Description: text",
  "Rank: 1",
  "Prompt: text",
  "Do not invent an object the script does not contain.",
].join("\n");

const rules: Record<ExtractKind, string> = {
  character: characterRules,
  scene: sceneRules,
  prop: propRules,
};

function compareTrimmed(left: string, right: string): number {
  if (left < right) return -1;
  if (right < left) return 1;
  return 0;
}

export function buildAssetsPrompt(
  script: string,
  kinds: readonly ExtractKind[],
  existingNames: readonly string[],
): string {
  const requested = kindOrder.filter((kind) => kinds.includes(kind));
  const names = existingNames.map((name) => name.trim()).filter((name) => name !== "").sort(compareTrimmed);
  const parts = [
    "Read this locked script and return only the requested kinds.",
    `Requested kinds: ${requested.join(", ")}.`,
    "Return one block per asset, and no other text. Separate blocks with a blank line.",
    "The picture prompt is the passage only. Do not put the visual style in it.",
    "Do not describe a second person on a character sheet. A scene prompt ends by stating the scene is empty. A prop prompt states a white background.",
    "How they talk is one sentence about pace, warmth, and the words they favor.",
    "A line they would say is one sentence in that voice. Use a line from the script when they speak. Do not add a plot event.",
  ];
  for (const kind of requested) parts.push(rules[kind]);
  if (names.length > 0) parts.push(`Already in this project:\n${names.join("\n")}`);
  parts.push(scriptWithoutOmittedScenes(script));
  return parts.join("\n\n");
}
