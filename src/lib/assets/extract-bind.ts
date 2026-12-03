import type { ExtractKind } from "../domain/job";
import type { Fact } from "../domain/fact";
import { sortFacts } from "../facts/rewrite-prompt";
import type { AppliedFakeRewrite, FakeMuapiResult } from "../jobs/muapi-result";

const sceneDot = " \u00B7 ";
const roles = new Set(["protagonist", "supporting", "extra"]);
const notProps = new Set(["cup", "phone", "furniture", "clothing"]);
const rankPattern = /^[1-9][0-9]*$/;
const unbilledReason = "MuAPI did not charge this extraction.";
const belowCostReason = "The extraction price does not clear the provider cost.";

const characterKeys = ["Character", "Role", "Appearance", "Styling"] as const;
const sceneKeys = ["Scene", "Time", "Description", "Lighting"] as const;
const propKeys = ["Prop", "Type", "Description", "Rank"] as const;

export type CharacterBlock = {
  kind: "character";
  name: string;
  role: "protagonist" | "supporting" | "extra";
  appearance: string;
  styling: string;
};

export type SceneBlock = {
  kind: "scene";
  location: string;
  time: string;
  description: string;
  lighting: string;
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

function parseCharacter(lines: readonly string[]): CharacterBlock | null {
  const values = valuesFor(lines, characterKeys);
  if (!values) return null;
  const name = canonicalName(values[0] ?? "");
  const role = values[1] ?? "";
  const appearance = values[2] ?? "";
  const styling = values[3] ?? "";
  if (name === "" || !roles.has(role)) return null;
  return { kind: "character", name, role: role as CharacterBlock["role"], appearance, styling };
}

function parseScene(lines: readonly string[]): SceneBlock | null {
  const values = valuesFor(lines, sceneKeys);
  if (!values) return null;
  const location = (values[0] ?? "").trim();
  const time = (values[1] ?? "").trim();
  const description = values[2] ?? "";
  const lighting = values[3] ?? "";
  if (location === "" || time === "" || description === "" || lighting === "") return null;
  return { kind: "scene", location, time, description, lighting };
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

function activeMatch(existing: readonly ExistingAsset[], kind: ExtractKind, name: string): ExistingAsset | null {
  return (
    existing.find(
      (asset) => asset.kind === kind && asset.deletedAt == null && asset.name === name,
    ) ?? null
  );
}

function sceneMatch(existing: readonly ExistingAsset[], location: string, time: string): ExistingAsset | null {
  const key = sceneMatchKey(location, time);
  return (
    existing.find((asset) => {
      if (asset.kind !== "scene" || asset.deletedAt != null) return false;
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
      facts: { role: block.role, appearance: block.appearance, styling: block.styling },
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
  const still = sortFacts(facts.filter((fact) => fact.stillTrue && fact.kind === factKind && fact.subject === write.name));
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
      (fact) => fact.stillTrue && fact.kind === "wardrobe" && fact.subject === write.name,
    );
    if (hasWardrobe) return null;
    return { kind: "wardrobe", subject: write.name, statement: styling };
  }
  if (kind === "prop") {
    const description = write.facts.description ?? "";
    if (description === "") return null;
    const hasProp = facts.some((fact) => fact.stillTrue && fact.kind === "prop" && fact.subject === write.name);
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
