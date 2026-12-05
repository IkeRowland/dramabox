import type { Fact } from "../domain/fact";
import type { AspectRatio } from "../domain/project";
import type { LineDelivery } from "../domain/shot";
import { firstWardrobeScene, sheetWardrobe, stillPromptFacts } from "../assets/scene-state";
import { sortFacts } from "../facts/rewrite-prompt";
import { coveringFactInstruction, factLine, sceneNumberPattern, spanCoversScene } from "../facts/span";
import type { AppliedFakeRewrite, FakeMuapiResult } from "../jobs/muapi-result";
import { scriptWithoutOmittedScenes } from "../script/revisions";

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

const sceneFormatLines = [
  "Build one still prompt for this one scene.",
  "The prompt is one passage for a still establishing shot, framed for the project's aspect ratio.",
  "A 9:16 project is composed tall. It is not a wide frame to be cropped later.",
  "State foreground, midground, background, entrances, floor, walls, and where the key dressing sits.",
  "Those positions are the geography later coverage has to obey.",
  "Carry the stored location, time, and lighting.",
  "End by stating the scene is empty.",
  "Describe no person, no readable sign, and nothing in motion.",
  "Write no visual-style words.",
  "Write no city rules. The city is added after you.",
];

const interiorSceneLine = "Describe this room. Do not describe the facade.";
const exteriorSceneLine = "Describe the facade, the gate, or the frontage. Do not describe the furniture inside.";

function sceneFormat(side: "interior" | "exterior" | null | undefined): string {
  const lines = [...sceneFormatLines];
  if (side === "interior") lines.push(interiorSceneLine);
  if (side === "exterior") lines.push(exteriorSceneLine);
  lines.push("Return the passage and no other text.");
  return lines.join("\n");
}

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
  side?: "interior" | "exterior" | null;
  sceneNumber?: string | null;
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
  const facts = asset.seasonFacts ?? [];
  const scene = typeof asset.sceneNumber === "string" ? asset.sceneNumber.trim() : "";
  if (sceneNumberPattern.test(scene)) {
    const matched = facts.filter(
      (fact) => fact.kind === "wardrobe" && fact.subject === own && spanCoversScene(fact, scene),
    );
    return sortFacts(matched).map((fact) => factLine(fact));
  }
  return sheetWardrobe(facts, own, firstWardrobeScene(facts, own)).wardrobe.map((fact) => factLine(fact));
}

export function buildAssetPrompt(asset: StillPromptAsset): string {
  const format =
    asset.kind === "character" ? characterFormat : asset.kind === "scene" ? sceneFormat(asset.side) : propFormat;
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
  if (asset.kind === "scene") {
    const covering = stillPromptFacts(asset.seasonFacts ?? [], asset.sceneNumber ?? "");
    if (covering.length > 0) {
      text += `\n\nStill true, do not contradict:\n${covering.map((fact) => factLine(fact)).join("\n")}\n${coveringFactInstruction}`;
    }
    return text;
  }
  if (asset.kind !== "character") return text;
  const cast = otherCast(asset);
  if (cast.length > 0) {
    text += `\n\nOther people in this cast:\n${cast.join("\n")}`;
  }
  const wardrobe = wardrobeLines(asset);
  if (wardrobe.length > 0) {
    text += `\n\nStill true, do not contradict:\n${wardrobe.join("\n")}\n${coveringFactInstruction}`;
  }
  return text;
}

export type PlacePromptLines = {
  light: string;
  ground: string;
  movement: string;
  distinguish: string;
};

export type SitePromptLines = {
  materials: string;
  condition: string;
  side: "interior" | "exterior";
};

function sitePromptLines(site: SitePromptLines | null | undefined): string | null {
  if (!site) return null;
  const materials = site.materials.trim();
  const condition = site.condition.trim();
  if (materials === "" || condition === "" || (site.side !== "interior" && site.side !== "exterior")) {
    return null;
  }
  return `Materials: ${materials}\nCondition: ${condition}\nSide: ${site.side}`;
}

export function storeAssetPrompt(
  fragment: string,
  passage: string,
  place?: PlacePromptLines | null,
  site?: SitePromptLines | null,
): string | null {
  const style = fragment.trim();
  const text = passage.trim();
  if (style === "" || text === "") return null;
  if (!place) return `${style}\n${text}`;
  const light = place.light.trim();
  const ground = place.ground.trim();
  const movement = place.movement.trim();
  const distinguish = place.distinguish.trim();
  if (light === "" || ground === "" || movement === "" || distinguish === "") {
    return `${style}\n${text}`;
  }
  const placeBlock = `Light: ${light}\nGround: ${ground}\nMovement: ${movement}\nDistinguish: ${distinguish}`;
  const siteBlock = sitePromptLines(site);
  if (!siteBlock) return `${style}\n\n${placeBlock}\n\n${text}`;
  return `${style}\n\n${placeBlock}\n\n${siteBlock}\n\n${text}`;
}

const styleDevelopRequest = [
  "Develop this visual style.",
  "Write a look line of one sentence for the person choosing it.",
  "Write a description of three or four sentences that explains the look.",
  "Write the lens, the movement, the light, the palette, the texture, and the never line.",
  "Write the prompt in one or two English sentences. The prompt is what later images start with.",
  "Use the brief and each reference. Take only what its take line says. Leave out what its leave line says.",
  "Do not copy a person, a title, or a story from a reference.",
  "Do not reproduce a reference frame. Use a reference only for its rules.",
  "Write no city, no room, and no character.",
  "Return only these labels, each on its own line:",
  "Look:",
  "Description:",
  "Lens:",
  "Movement:",
  "Light:",
  "Palette:",
  "Texture:",
  "Never:",
  "Prompt:",
].join("\n");

export type StyleReferenceKind = "image" | "clip" | "url";

export type StyleRole = "style" | "light" | "camera";

export type StyleReferenceInput = {
  kind: StyleReferenceKind;
  role: StyleRole;
  take: string;
  leave: string;
  rightsConfirmed: boolean;
  page?: string;
};

const unreadPage = "The link could not be read.";

const pictureFrameLine: Record<StyleRole, string> = {
  style: "A frame of the style only.",
  light: "A frame of the light only.",
  camera: "A frame of the camera only.",
};

export type StyleRules = {
  lens: string;
  movement: string;
  light: string;
  palette: string;
  texture: string;
  never: string;
};

export type StyleDevelopText = {
  lookLine: string;
  description: string;
  rules: StyleRules;
  prompt: string;
};

export type StylePictureJob = {
  part: StyleRole;
  prompt: string;
};

function referenceBlock(reference: StyleReferenceInput): string {
  const lines = [
    "Reference:",
    `Kind: ${reference.kind}`,
    `Role: ${reference.role}`,
    `Take: ${reference.take.trim()}`,
    `Leave: ${reference.leave.trim()}`,
  ];
  if (reference.kind === "url") {
    const page = reference.page?.trim() ?? "";
    lines.push(`Page: ${page === "" ? unreadPage : page}`);
  }
  return lines.join("\n");
}

export function buildStylePrompt(
  brief: string,
  references: readonly StyleReferenceInput[],
): string {
  const sections = [styleDevelopRequest, `Brief: ${brief.trim()}`];
  for (const reference of references) {
    if (!reference.rightsConfirmed) continue;
    sections.push(referenceBlock(reference));
  }
  return sections.join("\n\n");
}

function labelAt(line: string): { label: string; rest: string } | null {
  const match = /^(Look|Description|Lens|Movement|Light|Palette|Texture|Never|Prompt):(.*)$/.exec(line);
  if (!match) return null;
  return { label: match[1] ?? "", rest: (match[2] ?? "").trim() };
}

export function parseStyleDevelop(output: string): StyleDevelopText | null {
  const chunks = new Map<string, string>();
  let current = "";
  const normalized = output.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (const line of normalized.split("\n")) {
    const labeled = labelAt(line);
    if (labeled) {
      current = labeled.label;
      const previous = chunks.get(current);
      chunks.set(current, previous === undefined ? labeled.rest : `${previous}\n${labeled.rest}`.trim());
      continue;
    }
    if (current === "") continue;
    const previous = chunks.get(current) ?? "";
    chunks.set(current, `${previous}\n${line}`.trim());
  }

  const lookLine = (chunks.get("Look") ?? "").trim();
  const description = (chunks.get("Description") ?? "").trim();
  const prompt = (chunks.get("Prompt") ?? "").trim();
  if (lookLine === "" || description === "" || prompt === "") return null;
  return {
    lookLine,
    description,
    prompt,
    rules: {
      lens: (chunks.get("Lens") ?? "").trim(),
      movement: (chunks.get("Movement") ?? "").trim(),
      light: (chunks.get("Light") ?? "").trim(),
      palette: (chunks.get("Palette") ?? "").trim(),
      texture: (chunks.get("Texture") ?? "").trim(),
      never: (chunks.get("Never") ?? "").trim(),
    },
  };
}

export function buildStylePicturePrompt(
  fragment: string,
  part: StyleRole,
  ownerImage: boolean,
): string {
  const lines = [
    fragment.trim(),
    pictureFrameLine[part],
    "Do not reproduce a reference frame.",
    "No people.",
  ];
  if (ownerImage) {
    lines.push("The owner image for this role is the reference to follow.");
  }
  return lines.join("\n");
}

export function stylePictureJobs(
  output: string,
  ownerImageRoles: readonly StyleRole[] = [],
): StylePictureJob[] {
  const parsed = parseStyleDevelop(output);
  if (!parsed) return [];
  return (["style", "light", "camera"] as const).map((part) => ({
    part,
    prompt: buildStylePicturePrompt(parsed.prompt, part, ownerImageRoles.includes(part)),
  }));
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
  "Plate: scene",
  "Join: cut",
  "When a reverse or a cut to the other person's close-up starts, end the block and start the next segment.",
  "If that cut is still inside a block, put Cut: reverse or Cut: close-up on its own line before the later sub-shots.",
  "A segment with no spoken line is B-roll.",
  "Plate: scene, city, or prop.",
  "Plate city is a picture of that city with no people and no room.",
  "Plate prop is the object already in the prop list.",
  "A dissolve or a match cut is its own segment and names the pictures it joins.",
  "Add no city, no journey, and no plate the script does not show.",
  "A cut is the gap between segments. Do not write a segment for a cut.",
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
    `Script:\n${scriptWithoutOmittedScenes(script)}`,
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

export function buildTransitionPrompt(fromDescription: string, toDescription: string): string {
  const from = fromDescription.trim();
  const to = toDescription.trim();
  if (from === "" || to === "") return "";
  return `${from} into ${to}`;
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

const beatPromptLines = [
  "Turn the raw text into beats.",
  "One beat is one action the viewer can see.",
  "Beats are not equal length. A short beat may follow a long one.",
  "Write no scene heading, no camera, and no line of dialogue.",
  "Add no event the raw text does not contain.",
  "The episode plays for about the stated length.",
  "Return only Beat: lines, in order.",
];

export function buildBeatPrompt(rawText: string, targetSeconds: number): string {
  return `${beatPromptLines.join("\n")}\n\nLength: ${targetSeconds}\n\nRaw: ${rawText}`;
}

export const onCameraSpeechHeader = "Speak these lines in the clip. Match the mouth to the words.";
export const offCameraSilenceLine = "Do not show a mouth speaking. These lines are not in the picture.";
export const grokSpeechUrl = "https://api.x.ai/v1/tts";

export type ShotSpeechLine = {
  id: string;
  speaker: string;
  text: string;
  delivery: LineDelivery;
  speechNote: string;
  speechSample: string;
};

export type SpeechRequest = {
  lineId: string;
  url: string;
  body: {
    text: string;
    language: "en";
  };
};

export type ShotSpeech = {
  spokenBlock: string;
  silenceBlock: string;
  speechRequests: SpeechRequest[];
  audio: boolean;
};

const offCameraDeliveries = new Set<LineDelivery>(["vo", "os", "phone"]);

function keptSpeechText(value: string): string {
  return value.trim();
}

export function buildShotSpeech(lines: readonly ShotSpeechLine[]): ShotSpeech {
  const onCamera = lines.filter(
    (line) => line.delivery === "on_camera" && keptSpeechText(line.text) !== "" && keptSpeechText(line.speaker) !== "",
  );
  const offCamera = lines.filter(
    (line) => offCameraDeliveries.has(line.delivery) && keptSpeechText(line.text) !== "",
  );
  const spoken: string[] = [];
  if (onCamera.length > 0) {
    spoken.push(onCameraSpeechHeader);
    const introduced = new Set<string>();
    for (const line of onCamera) {
      const speaker = keptSpeechText(line.speaker);
      if (!introduced.has(speaker)) {
        introduced.add(speaker);
        const note = onCamera
          .filter((item) => keptSpeechText(item.speaker) === speaker)
          .map((item) => keptSpeechText(item.speechNote))
          .find((item) => item !== "");
        const sample = onCamera
          .filter((item) => keptSpeechText(item.speaker) === speaker)
          .map((item) => keptSpeechText(item.speechSample))
          .find((item) => item !== "");
        if (note) spoken.push(`${speaker}, speech: ${note}`);
        if (sample) spoken.push(`${speaker}, sample: ${sample}`);
      }
      spoken.push(`${speaker}: ${keptSpeechText(line.text)}`);
    }
  }
  return {
    spokenBlock: spoken.join("\n"),
    silenceBlock: offCamera.length > 0 ? offCameraSilenceLine : "",
    speechRequests: offCamera.map((line) => ({
      lineId: line.id,
      url: grokSpeechUrl,
      body: { text: keptSpeechText(line.text), language: "en" },
    })),
    audio: onCamera.length > 0,
  };
}

export function shotVideoPrompt(picturePrompt: string, lines: readonly ShotSpeechLine[]): string {
  if (lines.length === 0) return picturePrompt;
  const speech = buildShotSpeech(lines);
  const extras = [speech.spokenBlock, speech.silenceBlock].filter((part) => part !== "");
  if (extras.length === 0) return picturePrompt;
  const picture = picturePrompt.trim();
  if (picture === "") return extras.join("\n\n");
  return [picture, ...extras].join("\n\n");
}

export function shotClipAsksForAudio(prompt: string): boolean {
  return prompt.includes(onCameraSpeechHeader);
}
