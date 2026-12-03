import type { Fact } from "../domain/fact";
import type { AspectRatio } from "../domain/project";
import { sortFacts } from "../facts/rewrite-prompt";
import type { AppliedFakeRewrite, FakeMuapiResult } from "../jobs/muapi-result";

const characterFormat = [
  "Build one still prompt for this one character.",
  "The prompt is one passage for this person. Two roles do not share a prompt.",
  "Name the features that separate this person from the others in the cast.",
  "The sheet is a front-face close-up of head and shoulders on the left, and three equal-height full-body views on the right, front, side, and back, so a later angle does not invent the unseen side of the face.",
  "The close-up and the three views share one face, one hairstyle, and one set of clothes, in a neutral pose, on a white background, in even light.",
  "Include the stored appearance and styling, including a still-true wardrobe fact.",
  "Include no second person, no prop in the hand, no label, and no dramatic shadow.",
  "Write no visual-style words.",
  "Return the passage and no other text.",
].join("\n");

const sceneFormat = [
  "Build one still prompt for this one scene.",
  "The prompt is one passage for a still establishing shot, framed for the project's aspect ratio.",
  "A 9:16 project is composed tall. It is not a wide frame to be cropped later.",
  "State foreground, midground, background, entrances, floor, walls, and where the key dressing sits.",
  "Those positions are the geography later coverage has to obey.",
  "Carry the stored location, time, and lighting.",
  "End by stating the scene is empty.",
  "Describe no person, no readable sign, and nothing in motion.",
  "Write no visual-style words.",
  "Return the passage and no other text.",
].join("\n");

const propFormat = [
  "Build one still prompt for this one prop.",
  "The prompt is one passage for that single object, fully in frame, in true proportion, on a white background.",
  "Carry the stored material, color, shape, size, and wear from the description. Leave out a quality the description does not state.",
  "Mention no plot, no person, no hand, and no room.",
  "Write no visual-style words.",
  "Return the passage and no other text.",
].join("\n");

export type StillPromptAsset = {
  kind: "character" | "scene" | "prop";
  name: string;
  facts: Readonly<Record<string, string>>;
  aspectRatio?: AspectRatio;
  otherNames?: readonly string[];
  seasonFacts?: readonly Fact[];
  packBody?: string | null;
};

function trimmed(value: string | undefined): string {
  if (typeof value !== "string") return "";
  return value.trim();
}

function field(label: string, value: string | undefined): string | null {
  const text = trimmed(value);
  if (text === "") return null;
  return `${label}${text}`;
}

function characterFields(asset: StillPromptAsset): string[] {
  return [
    field("Name: ", asset.name),
    field("Appearance: ", asset.facts.appearance),
    field("Styling: ", asset.facts.styling),
  ].filter((line): line is string => line !== null);
}

function sceneFields(asset: StillPromptAsset): string[] {
  const ratio = asset.aspectRatio === "9:16" ? "9:16" : "16:9";
  return [
    field("Location: ", asset.facts.location),
    field("Time: ", asset.facts.time),
    field("Description: ", asset.facts.description),
    field("Lighting: ", asset.facts.lighting),
    `Aspect ratio: ${ratio}`,
  ].filter((line): line is string => line !== null);
}

function propFields(asset: StillPromptAsset): string[] {
  return [
    field("Name: ", asset.name),
    field("Type: ", asset.facts.type),
    field("Description: ", asset.facts.description),
  ].filter((line): line is string => line !== null);
}

function otherCast(asset: StillPromptAsset): string[] {
  const own = trimmed(asset.name);
  const names = (asset.otherNames ?? [])
    .map((name) => name.trim())
    .filter((name) => name !== "" && name !== own);
  names.sort((left, right) => (left < right ? -1 : right < left ? 1 : 0));
  return names;
}

function wardrobeLines(asset: StillPromptAsset): string[] {
  const own = trimmed(asset.name);
  const matched = (asset.seasonFacts ?? []).filter(
    (fact) => fact.stillTrue && fact.kind === "wardrobe" && fact.subject === own,
  );
  return sortFacts(matched).map((fact) => `${fact.kind}: ${fact.subject}: ${fact.statement}`);
}

export function buildAssetPrompt(asset: StillPromptAsset): string {
  const format =
    asset.kind === "character" ? characterFormat : asset.kind === "scene" ? sceneFormat : propFormat;
  const pack = typeof asset.packBody === "string" ? asset.packBody.trim() : "";
  const sections = pack === "" ? [format] : [pack, format];
  let text = sections.join("\n\n");
  const fields =
    asset.kind === "character"
      ? characterFields(asset)
      : asset.kind === "scene"
        ? sceneFields(asset)
        : propFields(asset);
  if (fields.length > 0) {
    text += `\n\n${fields.join("\n")}`;
  }
  if (asset.kind !== "character") return text;
  const cast = otherCast(asset);
  if (cast.length > 0) {
    text += `\n\nOther people in this cast:\n${cast.join("\n")}`;
  }
  const wardrobe = wardrobeLines(asset);
  if (wardrobe.length > 0) {
    text += `\n\nStill true, do not contradict:\n${wardrobe.join("\n")}`;
  }
  return text;
}

export function storeAssetPrompt(fragment: string, passage: string): string | null {
  const style = fragment.trim();
  const text = passage.trim();
  if (style === "" || text === "") return null;
  return `${style}\n${text}`;
}

const unbilledReason = "MuAPI did not charge this still prompt.";
const belowCostReason = "The still-prompt price does not clear the provider cost.";

function hasOutput(text: string | null): boolean {
  return text !== null && text.trim() !== "";
}

function priceClears(creditCharge: number, amountUsd: number | null): amountUsd is number {
  return amountUsd !== null && Number.isFinite(amountUsd) && Number.isFinite(creditCharge) && creditCharge > amountUsd;
}

function keptReason(reason: string | null): string {
  if (reason !== null && reason.trim() !== "") return reason;
  return unbilledReason;
}

export function applyFakeStillPromptResult(
  creditCharge: number,
  result: FakeMuapiResult,
): AppliedFakeRewrite {
  if (result.refunded || !result.billed) {
    return {
      status: "failed",
      amountUsd: result.amountUsd,
      providerBilled: false,
      failureCode: null,
      failureReason: keptReason(result.failureReason),
      outputText: result.outputText,
      requestId: result.requestId,
      voidDebit: true,
    };
  }

  if (!priceClears(creditCharge, result.amountUsd)) {
    return {
      status: "failed",
      amountUsd: result.amountUsd,
      providerBilled: true,
      failureCode: "below_cost",
      failureReason: belowCostReason,
      outputText: result.outputText,
      requestId: result.requestId,
      voidDebit: true,
    };
  }

  if (result.status === "completed" && hasOutput(result.outputText)) {
    return {
      status: "succeeded",
      amountUsd: result.amountUsd,
      providerBilled: true,
      failureCode: null,
      failureReason: null,
      outputText: result.outputText,
      requestId: result.requestId,
      voidDebit: false,
    };
  }

  return {
    status: "recoverable",
    amountUsd: result.amountUsd,
    providerBilled: true,
    failureCode: null,
    failureReason: result.failureReason,
    outputText: result.outputText,
    requestId: result.requestId,
    voidDebit: false,
  };
}

const storyboardRequest = [
  "Break this locked script into storyboard segments.",
  "One segment is one later video of 8 to 15 seconds with 2 to 4 sub-shots.",
  "Sub-shots may change size or subject. They stay on one side of the line between the actors.",
  "A reverse, or a cut to the other person's close-up, is the next segment.",
  "Nothing mirrors the frame.",
  "A segment stays in one scene.",
  "A beat boundary, including a change of place, a reversal, or an emotional peak, starts a new segment.",
  "The target length is about one minute of screen time per 150 words of script, then about 12 seconds per segment, within a fifth either way.",
  "A transition is 8 to 10 seconds. A plot segment is 10 to 15. A reversal or emotional peak is 12 to 15.",
  "Spoken words need at least their length at about 2.5 words a second, plus 2 seconds.",
  "Words that do not fit move to the next segment.",
  "Add no beat the script does not contain.",
  "Bind the scene, the characters who are seen or heard, and the props that are used or shown close.",
  "Use only the stored names below. Do not bind a name that is not listed.",
  "Store shot type, camera angle, and camera movement.",
  "Write the description sub-shot by sub-shot. The picture comes first.",
  'A spoken line is stored as Name says: "line", for the member and for the later stem.',
  "Narration uses that same line. Invent no line. One speaker is named on a line. The listener is not given that line.",
  "Do not write the video prompt. The server writes adjoining lines of at most 3 seconds that add up to the duration.",
  "Each sub-shot becomes one or two of those lines, in order.",
  "The video prompt names people and the place with @Name and describes only what is visible.",
  "Spoken words, narration, music, and room tone stay out of the picture.",
  "Show a feeling as a visible action.",
  "Leave camera side, screen direction, look target, and the sound note empty.",
  "Return the blocks and no other text.",
  "A block is these lines:",
  "Segment: 1",
  "Scene: Location \u00B7 Time",
  "Characters: Name, Name",
  "Props: Name",
  "Shot type: text",
  "Camera angle: text",
  "Camera movement: text",
  "Duration: 12",
  "Atmosphere: text",
  "Sub-shot: 1",
  "Picture: text",
  "Sub-shot: 2",
  "Picture: text",
  'Line: Name says: "line"',
  "When a reverse or a cut to the other person's close-up starts, end the block and start the next segment.",
  "If that cut is still inside a block, put Cut: reverse or Cut: close-up on its own line before the later sub-shots.",
].join("\n");

function byCodeUnit(left: string, right: string): number {
  if (left < right) return -1;
  if (right < left) return 1;
  return 0;
}

function sortedNames(names: readonly string[]): string[] {
  return [...names].sort(byCodeUnit);
}

function listedNames(label: string, names: readonly string[]): string {
  return `${label}:\n${sortedNames(names).join("\n")}`;
}

export function buildStoryboardPrompt(
  script: string,
  characters: readonly string[],
  scenes: readonly string[],
  props: readonly string[],
  packBody: string | null,
): string {
  const pack = typeof packBody === "string" ? packBody.trim() : "";
  const propsSection = props.length === 0 ? "Props: none" : listedNames("Props", props);
  const sections = [
    storyboardRequest,
    listedNames("Characters", characters),
    listedNames("Scenes", scenes),
    propsSection,
    `Script:\n${script}`,
  ];
  if (pack !== "") sections.unshift(pack);
  return sections.join("\n\n");
}

function durationSeconds(durationMs: number): number | null {
  if (typeof durationMs !== "number" || !Number.isInteger(durationMs)) return null;
  if (durationMs < 8000 || durationMs > 15000 || durationMs % 1000 !== 0) return null;
  return durationMs / 1000;
}

function pictureLines(description: string): string[] {
  const pictures: string[] = [];
  for (const line of description.split("\n")) {
    const match = /^Sub-shot \d+\. (.+)$/.exec(line.trim());
    if (!match) continue;
    const picture = match[1].trim();
    if (picture === "") continue;
    pictures.push(picture);
  }
  return pictures;
}

function spanLengths(seconds: number): number[] {
  const lengths: number[] = [];
  let remaining = seconds;
  while (remaining > 3) {
    lengths.push(3);
    remaining -= 3;
  }
  if (remaining > 0) lengths.push(remaining);
  return lengths;
}

export function buildShotPrompt(
  description: string,
  durationMs: number,
  characters: readonly string[],
  scene: string,
  props: readonly string[],
): string {
  const seconds = durationSeconds(durationMs);
  if (seconds === null) return "";
  const pictures = pictureLines(description);
  if (pictures.length < 2 || pictures.length > 4) return "";
  const lengths = spanLengths(seconds);
  const spanCount = lengths.length;
  const shotCount = pictures.length;
  if (spanCount < shotCount || spanCount > shotCount * 2) return "";
  const paired = spanCount - shotCount;
  const names = [
    ...sortedNames(characters).map((name) => `@${name}`),
    `@${scene}`,
    ...sortedNames(props).map((name) => `@${name}`),
  ].join(" ");
  const lines: string[] = [];
  let cursor = 0;
  let start = 0;
  for (let index = 0; index < shotCount; index += 1) {
    const count = index < paired ? 2 : 1;
    for (let span = 0; span < count; span += 1) {
      const end = start + lengths[cursor];
      cursor += 1;
      if (lines.length === 0) {
        lines.push(`${start}-${end} ${names}. ${pictures[index]}`);
      } else {
        lines.push(`${start}-${end} ${pictures[index]}`);
      }
      start = end;
    }
  }
  return lines.join("\n");
}
