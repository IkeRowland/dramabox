import type { ExtractKind } from "../domain/job";
import type { Fact } from "../domain/fact";
import { sortFacts } from "../facts/rewrite-prompt";
import { spanCoversScene } from "../facts/span";
import type { AppliedFakeRewrite, FakeMuapiResult } from "../jobs/muapi-result";

const sceneDot = " \u00B7 ";
const roles = new Set(["protagonist", "supporting", "extra"]);
const notProps = new Set(["cup", "phone", "furniture", "clothing"]);
const rankPattern = /^[1-9][0-9]*$/;
const unbilledReason = "MuAPI did not charge this extraction.";
const belowCostReason = "The extraction price does not clear the provider cost.";

const characterKeys = ["Character", "Role", "Appearance", "Styling"] as const;
const sceneKeys = [
  "Scene",
  "Time",
  "Description",
  "Lighting",
  "Place",
  "Light",
  "Ground",
  "Movement",
  "Distinguish",
  "Site",
  "Kind",
  "Materials",
  "Condition",
  "Side",
] as const;
const siteKinds = new Set(["home", "public"]);
const interiorCues = ["cooking", "parlor", "bedroom"] as const;
const exteriorCues = ["gate", "street"] as const;
const propKeys = ["Prop", "Type", "Description", "Rank"] as const;

export type CharacterBlock = {
  kind: "character";
  name: string;
  role: "protagonist" | "supporting" | "extra";
  appearance: string;
  styling: string;
  speechNote: string;
  speechSample: string;
};

export type SceneBlock = {
  kind: "scene";
  location: string;
  time: string;
  description: string;
  lighting: string;
  place: string;
  light: string;
  ground: string;
  movement: string;
  distinguish: string;
  site: string;
  siteKind: "home" | "public";
  materials: string;
  condition: string;
  side: "interior" | "exterior" | "";
};

export type PropBlock = {
  kind: "prop";
  name: string;
  type: string;
  description: string;
  rank: string;
};

export type ExtractBlock = CharacterBlock | SceneBlock | PropBlock;

export type ExistingAsset = {
  id: string;
  kind: ExtractKind;
  name: string;
  facts: Record<string, string>;
  deletedAt?: string | null;
  trashedAt?: string | null;
};

export type ExtractWrite = {
  action: "insert" | "update";
  assetId: string | null;
  kind: ExtractKind;
  name: string;
  facts: Record<string, string>;
};

export type AddedExtractFact = {
  kind: "wardrobe" | "prop";
  subject: string;
  statement: string;
};

export type ExtractContradiction = {
  subject: string;
  statement: string;
};

export function canonicalName(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.*) \([^()]*\)$/);
  if (!match) return trimmed;
  return match[1].trim();
}

function collapseSpace(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function sceneMatchKey(location: string, time: string): string {
  return `${collapseSpace(location)}\n${collapseSpace(time)}`;
}

export function nearNameKey(raw: string): string {
  return collapseSpace(canonicalName(raw));
}

export function unbindEpisodeAsset(link: { episodeId: string; assetId: string }): {
  removedEpisodeId: string;
  keptAssetId: string;
} {
  return { removedEpisodeId: link.episodeId, keptAssetId: link.assetId };
}

function headingToken(location: string): string {
  return /^([A-Za-z]+)/.exec(location.trim())?.[1]?.toUpperCase() ?? "";
}

function hasCue(text: string, cue: string): boolean {
  return new RegExp(`\\b${cue}\\b`, "i").test(text);
}

export function sceneSide(location: string, description: string): "interior" | "exterior" | null {
  const token = headingToken(location);
  if (token === "INT") return "interior";
  if (token === "EXT") return "exterior";
  const text = `${location}\n${description}`;
  const interior = interiorCues.some((cue) => hasCue(text, cue));
  const exterior = hasCue(text, "compound yard") || exteriorCues.some((cue) => hasCue(text, cue));
  if (interior === exterior) return null;
  if (interior) return "interior";
  return "exterior";
}

export function storedSceneName(location: string, time: string): string {
  return `${location.trim()}${sceneDot}${time.trim()}`;
}

function readValue(line: string, key: string): string | null {
  const prefix = `${key}:`;
  if (!line.startsWith(prefix)) return null;
  const value = line.slice(prefix.length).trim();
  if (value === "") return null;
  return value;
}

function splitBlocks(outputText: string): string[][] {
  const lines = outputText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (line.trim() === "") {
      if (current.length > 0) {
        blocks.push(current);
        current = [];
      }
      continue;
    }
    current.push(line.trim());
  }
  if (current.length > 0) blocks.push(current);
  return blocks;
}

function readListed(line: string, key: string, allowEmpty: boolean): string | null {
  const prefix = `${key}:`;
  if (!line.startsWith(prefix)) return null;
  const value = line.slice(prefix.length).trim();
  if (value === "" && !allowEmpty) return null;
  return value;
}

function valuesFor(lines: readonly string[], keys: readonly string[]): string[] | null {
  if (lines.length !== keys.length) return null;
  const values: string[] = [];
  for (let index = 0; index < keys.length; index += 1) {
    const value = readValue(lines[index] ?? "", keys[index] ?? "");
    if (value === null) return null;
    values.push(value);
  }
  return values;
}

function collapseLater<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  const kept: T[] = [];
  for (const item of items) {
    const key = keyOf(item);
    const index = kept.findIndex((existing) => keyOf(existing) === key);
    if (index >= 0) kept.splice(index, 1);
    kept.push(item);
  }
  return kept;
}

function oneLine(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function parseCharacter(lines: readonly string[]): CharacterBlock | null {
  const withSpeech = lines.length === characterKeys.length + 2;
  if (lines.length !== characterKeys.length && !withSpeech) return null;
  const keys = withSpeech ? [...characterKeys, "Note", "Sample"] : [...characterKeys];
  const values: string[] = [];
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index] ?? "";
    const allowEmpty = key === "Note" || key === "Sample";
    const value = allowEmpty ? readListed(lines[index] ?? "", key, true) : readValue(lines[index] ?? "", key);
    if (value === null) return null;
    values.push(value);
  }
  const name = canonicalName(values[0] ?? "");
  const role = values[1] ?? "";
  const appearance = values[2] ?? "";
  const styling = values[3] ?? "";
  if (name === "" || !roles.has(role)) return null;
  return {
    kind: "character",
    name,
    role: role as CharacterBlock["role"],
    appearance,
    styling,
    speechNote: oneLine(values[4] ?? ""),
    speechSample: oneLine(values[5] ?? ""),
  };
}

function parseScene(lines: readonly string[]): SceneBlock | null {
  if (lines.length !== sceneKeys.length) return null;
  const values: string[] = [];
  for (let index = 0; index < sceneKeys.length; index += 1) {
    const key = sceneKeys[index] ?? "";
    const value = readListed(lines[index] ?? "", key, key === "Materials");
    if (value === null) return null;
    values.push(value);
  }
  const location = (values[0] ?? "").trim();
  const time = (values[1] ?? "").trim();
  const description = values[2] ?? "";
  const lighting = values[3] ?? "";
  const place = (values[4] ?? "").trim();
  const light = (values[5] ?? "").trim();
  const ground = (values[6] ?? "").trim();
  const movement = (values[7] ?? "").trim();
  const distinguish = (values[8] ?? "").trim();
  const site = (values[9] ?? "").trim();
  const siteKind = (values[10] ?? "").trim().toLowerCase();
  const materials = (values[11] ?? "").trim();
  const condition = (values[12] ?? "").trim();
  if (
    location === "" ||
    time === "" ||
    description === "" ||
    lighting === "" ||
    place === "" ||
    light === "" ||
    ground === "" ||
    movement === "" ||
    distinguish === "" ||
    site === "" ||
    !siteKinds.has(siteKind) ||
    condition === ""
  ) {
    return null;
  }
  const side = sceneSide(location, description) ?? "";
  return {
    kind: "scene",
    location,
    time,
    description,
    lighting,
    place,
    light,
    ground,
    movement,
    distinguish,
    site,
    siteKind: siteKind as SceneBlock["siteKind"],
    materials,
    condition,
    side,
  };
}

function parseProp(lines: readonly string[]): PropBlock | null {
  const values = valuesFor(lines, propKeys);
  if (!values) return null;
  const name = canonicalName(values[0] ?? "");
  const type = values[1] ?? "";
  const description = values[2] ?? "";
  const rank = values[3] ?? "";
  if (name === "" || type === "" || description === "" || !rankPattern.test(rank)) return null;
  if (notProps.has(name.toLowerCase())) return null;
  return { kind: "prop", name, type, description, rank };
}

export function parseExtractBlocks(kind: ExtractKind, outputText: string): ExtractBlock[] {
  const blocks = splitBlocks(outputText);
  if (kind === "character") {
    const parsed: CharacterBlock[] = [];
    for (const lines of blocks) {
      const block = parseCharacter(lines);
      if (block) parsed.push(block);
    }
    return collapseLater(parsed, (block) => block.name);
  }
  if (kind === "scene") {
    const parsed: SceneBlock[] = [];
    for (const lines of blocks) {
      const block = parseScene(lines);
      if (block) parsed.push(block);
    }
    return collapseLater(parsed, (block) => sceneMatchKey(block.location, block.time));
  }
  const parsed: PropBlock[] = [];
  for (const lines of blocks) {
    const block = parseProp(lines);
    if (block) parsed.push(block);
  }
  const collapsed = collapseLater(parsed, (block) => block.name);
  collapsed.sort((left, right) => {
    const byRank = Number(left.rank) - Number(right.rank);
    if (byRank !== 0) return byRank;
    if (left.name < right.name) return -1;
    if (right.name < left.name) return 1;
    return 0;
  });
  return collapsed.slice(0, 3);
}

export type BuildCharacterBlock = {
  kind: "character";
  name: string;
  role: "protagonist" | "supporting" | "extra";
  appearance: string;
  styling: string;
  speechNote: string;
  speechSample: string;
  prompt: string;
};

export type BuildSceneBlock = SceneBlock & { prompt: string };

export type BuildPropBlock = PropBlock & { prompt: string };

export type BuildBlock = BuildCharacterBlock | BuildSceneBlock | BuildPropBlock;

const buildCharacterKeys = ["Character", "Role", "Appearance", "Styling", "Speech", "Sample", "Prompt"] as const;

function parseBuildCharacter(lines: readonly string[]): BuildCharacterBlock | null {
  if (lines.length !== buildCharacterKeys.length) return null;
  const values: string[] = [];
  for (let index = 0; index < buildCharacterKeys.length; index += 1) {
    const key = buildCharacterKeys[index] ?? "";
    const allowEmpty = key === "Speech" || key === "Sample" || key === "Prompt";
    const value = allowEmpty ? readListed(lines[index] ?? "", key, true) : readValue(lines[index] ?? "", key);
    if (value === null) return null;
    values.push(value);
  }
  const name = canonicalName(values[0] ?? "");
  const role = values[1] ?? "";
  const appearance = values[2] ?? "";
  const styling = values[3] ?? "";
  if (name === "" || !roles.has(role)) return null;
  return {
    kind: "character",
    name,
    role: role as BuildCharacterBlock["role"],
    appearance,
    styling,
    speechNote: oneLine(values[4] ?? ""),
    speechSample: oneLine(values[5] ?? ""),
    prompt: (values[6] ?? "").trim(),
  };
}

function parseBuildScene(lines: readonly string[]): BuildSceneBlock | null {
  if (lines.length !== sceneKeys.length + 1) return null;
  const scene = parseScene(lines.slice(0, sceneKeys.length));
  if (!scene) return null;
  const prompt = readListed(lines[sceneKeys.length] ?? "", "Prompt", true);
  if (prompt === null) return null;
  return { ...scene, prompt: prompt.trim() };
}

function parseBuildProp(lines: readonly string[]): BuildPropBlock | null {
  if (lines.length !== propKeys.length + 1) return null;
  const prop = parseProp(lines.slice(0, propKeys.length));
  if (!prop) return null;
  const prompt = readListed(lines[propKeys.length] ?? "", "Prompt", true);
  if (prompt === null) return null;
  return { ...prop, prompt: prompt.trim() };
}

export function parseBuildAssets(outputText: string, kinds: readonly ExtractKind[]): BuildBlock[] {
  const wanted = new Set(kinds);
  const characters: BuildCharacterBlock[] = [];
  const scenes: BuildSceneBlock[] = [];
  const props: BuildPropBlock[] = [];
  for (const lines of splitBlocks(outputText)) {
    const head = lines[0] ?? "";
    if (wanted.has("character") && head.startsWith("Character:")) {
      const block = parseBuildCharacter(lines);
      if (block) characters.push(block);
    } else if (wanted.has("scene") && head.startsWith("Scene:")) {
      const block = parseBuildScene(lines);
      if (block) scenes.push(block);
    } else if (wanted.has("prop") && head.startsWith("Prop:")) {
      const block = parseBuildProp(lines);
      if (block) props.push(block);
    }
  }
  const ranked = collapseLater(props, (block) => block.name);
  ranked.sort((left, right) => {
    const byRank = Number(left.rank) - Number(right.rank);
    if (byRank !== 0) return byRank;
    if (left.name < right.name) return -1;
    if (right.name < left.name) return 1;
    return 0;
  });
  return [
    ...collapseLater(characters, (block) => block.name),
    ...collapseLater(scenes, (block) => sceneMatchKey(block.location, block.time)),
    ...ranked.slice(0, 3),
  ];
}

function activeRow(asset: ExistingAsset): boolean {
  return asset.deletedAt == null && asset.trashedAt == null;
}

function activeMatch(existing: readonly ExistingAsset[], kind: ExtractKind, name: string): ExistingAsset | null {
  const key = nearNameKey(name);
  if (key === "") return null;
  return (
    existing.find(
      (asset) => asset.kind === kind && activeRow(asset) && nearNameKey(asset.name) === key,
    ) ?? null
  );
}

function sceneMatch(existing: readonly ExistingAsset[], location: string, time: string): ExistingAsset | null {
  const key = sceneMatchKey(location, time);
  return (
    existing.find((asset) => {
      if (asset.kind !== "scene" || !activeRow(asset)) return false;
      return sceneMatchKey(asset.facts.location ?? "", asset.facts.time ?? "") === key;
    }) ?? null
  );
}

function writeFor(kind: ExtractKind, block: ExtractBlock, existing: readonly ExistingAsset[]): ExtractWrite | null {
  if (block.kind !== kind) return null;
  if (block.kind === "character") {
    const match = activeMatch(existing, "character", block.name);
    return {
      action: match ? "update" : "insert",
      assetId: match ? match.id : null,
      kind: "character",
      name: block.name,
      facts: {
        role: block.role,
        appearance: block.appearance,
        styling: block.styling,
        speech_note: block.speechNote,
        speech_sample: block.speechSample,
      },
    };
  }
  if (block.kind === "scene") {
    const match = sceneMatch(existing, block.location, block.time);
    return {
      action: match ? "update" : "insert",
      assetId: match ? match.id : null,
      kind: "scene",
      name: match ? match.name : storedSceneName(block.location, block.time),
      facts: {
        location: block.location,
        time: block.time,
        description: block.description,
        lighting: block.lighting,
        place: block.place,
        light: block.light,
        ground: block.ground,
        movement: block.movement,
        distinguish: block.distinguish,
        site: block.site,
        kind: block.siteKind,
        materials: block.materials,
        condition: block.condition,
        side: block.side,
      },
    };
  }
  const match = activeMatch(existing, "prop", block.name);
  return {
    action: match ? "update" : "insert",
    assetId: match ? match.id : null,
    kind: "prop",
    name: block.name,
    facts: { type: block.type, description: block.description, rank: block.rank },
  };
}

function firstClash(
  kind: ExtractKind,
  write: ExtractWrite,
  facts: readonly Fact[],
): ExtractContradiction | null {
  if (kind === "scene") return null;
  const factKind = kind === "character" ? "wardrobe" : "prop";
  const text = kind === "character" ? (write.facts.styling ?? "") : (write.facts.description ?? "");
  const still = sortFacts(
    facts.filter(
      (fact) => spanCoversScene(fact) && fact.kind === factKind && fact.subject === write.name,
    ),
  );
  for (const fact of still) {
    if (!text.includes(fact.statement)) {
      return { subject: fact.subject, statement: fact.statement };
    }
  }
  return null;
}

function factToAdd(kind: ExtractKind, write: ExtractWrite, facts: readonly Fact[]): AddedExtractFact | null {
  if (kind === "character") {
    const styling = write.facts.styling ?? "";
    if (styling === "") return null;
    const hasWardrobe = facts.some(
      (fact) => spanCoversScene(fact) && fact.kind === "wardrobe" && fact.subject === write.name,
    );
    if (hasWardrobe) return null;
    return { kind: "wardrobe", subject: write.name, statement: styling };
  }
  if (kind === "prop") {
    const description = write.facts.description ?? "";
    if (description === "") return null;
    const hasProp = facts.some(
      (fact) => spanCoversScene(fact) && fact.kind === "prop" && fact.subject === write.name,
    );
    if (hasProp) return null;
    return { kind: "prop", subject: write.name, statement: description };
  }
  return null;
}

export function bindExtraction(
  kind: ExtractKind,
  parsed: readonly ExtractBlock[],
  existing: readonly ExistingAsset[],
  facts: readonly Fact[],
): { writes: ExtractWrite[]; addedFacts: AddedExtractFact[]; contradiction: ExtractContradiction | null } {
  const writes: ExtractWrite[] = [];
  const addedFacts: AddedExtractFact[] = [];
  let contradiction: ExtractContradiction | null = null;
  for (const block of parsed) {
    const write = writeFor(kind, block, existing);
    if (!write) continue;
    const clash = firstClash(kind, write, facts);
    if (clash) {
      if (contradiction === null) contradiction = clash;
      continue;
    }
    writes.push(write);
    const added = factToAdd(kind, write, facts);
    if (added) addedFacts.push(added);
  }
  return { writes, addedFacts, contradiction };
}

export function extractContradictionMessage(fact: ExtractContradiction): string {
  const last = fact.statement.slice(-1);
  const closed = last === "." || last === "!" || last === "?";
  if (closed) {
    return `This extraction contradicts ${fact.subject}: ${fact.statement} The fact was not changed.`;
  }
  return `This extraction contradicts ${fact.subject}: ${fact.statement}. The fact was not changed.`;
}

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

export function applyFakeExtractResult(
  kind: ExtractKind,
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

  if (result.status === "completed" && kind === "prop") {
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
