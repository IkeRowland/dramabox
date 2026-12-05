import { z } from "zod";
import type { ExtractKind } from "../domain/job";
import { grokRequestFailedMessage, grokText, scriptGrokTimeoutMs } from "../grok/client";
import { storeAssetPrompt, type PlacePromptLines, type SitePromptLines } from "../prompts/build";
import { missingFragmentMessage } from "./prompt-stale";
import { buildAssetsPrompt } from "./build-assets-prompt";
import {
  nearNameKey,
  parseBuildAssets,
  sceneMatchKey,
  storedSceneName,
  type BuildBlock,
  type BuildCharacterBlock,
  type BuildPropBlock,
  type BuildSceneBlock,
} from "./extract-bind";

export const buildAssetsValidationMessage = "Check the text and try again.";
export const scriptNotLockedMessage = "The script is not locked.";
export const emptyLockedScriptMessage = "The locked script is empty.";
export const buildInFlightMessage = "Building assets.";

const buildBodySchema = z
  .strictObject({
    confirm: z.literal(true),
    episodeId: z.uuid(),
    kinds: z.array(z.enum(["character", "scene", "prop"])).min(1).max(3),
    rebuild: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (new Set(value.kinds).size !== value.kinds.length) {
      ctx.addIssue({ code: "custom", message: buildAssetsValidationMessage });
    }
  });

export function parseBuildAssetsBody(
  body: unknown,
): { ok: true; episodeId: string; kinds: ExtractKind[]; rebuild: boolean } | { ok: false } {
  const parsed = buildBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false };
  return {
    ok: true,
    episodeId: parsed.data.episodeId,
    kinds: parsed.data.kinds,
    rebuild: parsed.data.rebuild ?? false,
  };
}

export type BuildAssetFile = {
  id: string;
  role: string;
  approved: boolean;
};

export type BuildAssetRecord = {
  id: string;
  kind: ExtractKind;
  name: string;
  facts: Record<string, string>;
  prompt: string;
  promptStale: boolean;
  speechNote: string;
  speechSample: string;
  deletedAt?: string | null;
  trashedAt?: string | null;
  files?: readonly BuildAssetFile[];
};

export type BuildApplyResult = {
  assets: BuildAssetRecord[];
  touchedIds: string[];
  unapproveStillIds: string[];
};

function active(asset: BuildAssetRecord): boolean {
  return (asset.deletedAt ?? null) === null && (asset.trashedAt ?? null) === null;
}

function writeText(stored: string, incoming: string, rebuild: boolean): string {
  const next = incoming.trim();
  if (rebuild) return next === "" ? stored : next;
  if (stored.trim() !== "") return stored;
  return next;
}

function passageOnly(fragment: string, passage: string): string {
  const style = fragment.trim();
  let text = passage.trim();
  if (style !== "" && text.includes(style)) {
    text = text
      .split(style)
      .join(" ")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  return text;
}

function scenePlace(block: BuildSceneBlock): PlacePromptLines {
  return {
    light: block.light,
    ground: block.ground,
    movement: block.movement,
    distinguish: block.distinguish,
  };
}

function sceneSite(block: BuildSceneBlock): SitePromptLines | null {
  if (block.side !== "interior" && block.side !== "exterior") return null;
  return { materials: block.materials, condition: block.condition, side: block.side };
}

function composedPrompt(fragment: string, block: BuildBlock): string | null {
  const passage = passageOnly(fragment, block.prompt);
  if (passage === "") return null;
  if (block.kind === "scene") return storeAssetPrompt(fragment, passage, scenePlace(block), sceneSite(block));
  return storeAssetPrompt(fragment, passage);
}

function characterFacts(block: BuildCharacterBlock): Record<string, string> {
  return { role: block.role, appearance: block.appearance, styling: block.styling };
}

function sceneFacts(block: BuildSceneBlock): Record<string, string> {
  return {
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
  };
}

function propFacts(block: BuildPropBlock): Record<string, string> {
  return { type: block.type, description: block.description, rank: block.rank };
}

function incomingFacts(block: BuildBlock): Record<string, string> {
  if (block.kind === "character") return characterFacts(block);
  if (block.kind === "scene") return sceneFacts(block);
  return propFacts(block);
}

function mergeFacts(
  stored: Record<string, string>,
  incoming: Record<string, string>,
  rebuild: boolean,
): Record<string, string> {
  const next = { ...stored };
  for (const [key, value] of Object.entries(incoming)) {
    next[key] = writeText(stored[key] ?? "", value, rebuild);
  }
  return next;
}

function findMatch(existing: readonly BuildAssetRecord[], block: BuildBlock): BuildAssetRecord | null {
  if (block.kind === "scene") {
    const key = sceneMatchKey(block.location, block.time);
    return (
      existing.find((asset) => {
        if (asset.kind !== "scene" || !active(asset)) return false;
        return sceneMatchKey(asset.facts.location ?? "", asset.facts.time ?? "") === key;
      }) ?? null
    );
  }
  const key = nearNameKey(block.name);
  if (key === "") return null;
  return (
    existing.find((asset) => asset.kind === block.kind && active(asset) && nearNameKey(asset.name) === key) ??
    null
  );
}

function copyFiles(files: readonly BuildAssetFile[] | undefined): BuildAssetFile[] {
  return (files ?? []).map((file) => ({ ...file }));
}

function applyPrompt(
  asset: BuildAssetRecord,
  composed: string | null,
  rebuild: boolean,
): { prompt: string; promptStale: boolean; files: BuildAssetFile[]; unapproveStillIds: string[] } {
  const files = copyFiles(asset.files);
  if (!composed) {
    return { prompt: asset.prompt, promptStale: asset.promptStale, files, unapproveStillIds: [] };
  }
  const storedEmpty = asset.prompt.trim() === "";
  if (!rebuild && !storedEmpty) {
    return { prompt: asset.prompt, promptStale: asset.promptStale, files, unapproveStillIds: [] };
  }
  if (storedEmpty) {
    return { prompt: composed, promptStale: false, files, unapproveStillIds: [] };
  }
  if (asset.prompt === composed) {
    return { prompt: asset.prompt, promptStale: asset.promptStale, files, unapproveStillIds: [] };
  }
  const unapproveStillIds: string[] = [];
  const nextFiles = files.map((file) => {
    if (file.role !== "still" || !file.approved) return file;
    unapproveStillIds.push(file.id);
    return { ...file, approved: false };
  });
  return { prompt: composed, promptStale: true, files: nextFiles, unapproveStillIds };
}

export function applyBuildAssets(input: {
  outputText: string;
  kinds: readonly ExtractKind[];
  existing: readonly BuildAssetRecord[];
  rebuild: boolean;
  fragment: string;
}): BuildApplyResult {
  const parsed = parseBuildAssets(input.outputText, input.kinds);
  const assets: BuildAssetRecord[] = input.existing.map((asset) => ({
    ...asset,
    facts: { ...asset.facts },
    files: copyFiles(asset.files),
  }));
  const touchedIds: string[] = [];
  const unapproveStillIds: string[] = [];
  for (const block of parsed) {
    const match = findMatch(assets, block);
    const facts = incomingFacts(block);
    const composed = composedPrompt(input.fragment, block);
    if (!match) {
      const speechNote = block.kind === "character" ? block.speechNote.trim() : "";
      const speechSample = block.kind === "character" ? block.speechSample.trim() : "";
      const created: BuildAssetRecord = {
        id: crypto.randomUUID(),
        kind: block.kind,
        name: block.kind === "scene" ? storedSceneName(block.location, block.time) : block.name,
        facts: mergeFacts({}, facts, true),
        prompt: composed ?? "",
        promptStale: false,
        speechNote,
        speechSample,
        deletedAt: null,
        trashedAt: null,
        files: [],
      };
      assets.push(created);
      touchedIds.push(created.id);
      continue;
    }
    const speechNote =
      block.kind === "character" ? writeText(match.speechNote, block.speechNote, input.rebuild) : match.speechNote;
    const speechSample =
      block.kind === "character"
        ? writeText(match.speechSample, block.speechSample, input.rebuild)
        : match.speechSample;
    const prompt = applyPrompt(match, composed, input.rebuild);
    match.facts = mergeFacts(match.facts, facts, input.rebuild);
    match.speechNote = speechNote;
    match.speechSample = speechSample;
    match.prompt = prompt.prompt;
    match.promptStale = prompt.promptStale;
    match.files = prompt.files;
    unapproveStillIds.push(...prompt.unapproveStillIds);
    touchedIds.push(match.id);
  }
  return { assets, touchedIds, unapproveStillIds };
}

export async function runBuildAssets(
  input: {
    script: string;
    kinds: readonly ExtractKind[];
    existing: readonly BuildAssetRecord[];
    rebuild: boolean;
    fragment: string;
    secret: string;
  },
  deps: { fetchImpl: typeof fetch },
): Promise<{ ok: true; result: BuildApplyResult } | { ok: false; message: string }> {
  if (input.fragment.trim() === "") return { ok: false, message: missingFragmentMessage };
  if (input.script.trim() === "") return { ok: false, message: emptyLockedScriptMessage };
  const names = input.existing
    .filter((asset) => active(asset) && input.kinds.includes(asset.kind))
    .map((asset) => asset.name);
  const text = await grokText(
    input.secret,
    buildAssetsPrompt(input.script, input.kinds, names),
    deps.fetchImpl,
    scriptGrokTimeoutMs,
  );
  if (!text.ok || text.output === null || text.output.trim() === "") {
    return { ok: false, message: text.ok ? grokRequestFailedMessage : text.message };
  }
  return {
    ok: true,
    result: applyBuildAssets({
      outputText: text.output,
      kinds: input.kinds,
      existing: input.existing,
      rebuild: input.rebuild,
      fragment: input.fragment,
    }),
  };
}
