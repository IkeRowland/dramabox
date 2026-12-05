import { z } from "zod";
import type { ExtractKind } from "../domain/job";
import { canonicalName, nearNameKey, sceneMatchKey, storedSceneName } from "./extract-bind";

export const libraryFieldMessage = "Check the text and try again.";
export const activeNameMessage = "That name is already in the library.";
export const projectNearNameMessage = "That name is already in the project.";
export const trashedNameMessage = "Restore that asset. A second row was not added.";

const characterFields = z.strictObject({
  kind: z.literal("character"),
  name: z.string().trim().min(1).max(160),
  role: z.enum(["protagonist", "supporting", "extra"]),
  appearance: z.string().trim().min(1).max(2000),
  styling: z.string().trim().min(1).max(2000),
});

const sceneFields = z.strictObject({
  kind: z.literal("scene"),
  location: z.string().trim().min(1).max(160),
  time: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(2000),
  lighting: z.string().trim().min(1).max(2000),
});

const propFields = z.strictObject({
  kind: z.literal("prop"),
  name: z.string().trim().min(1).max(160),
  type: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(2000),
  rank: z.string().trim().min(1).max(40),
});

export type LibraryDraft = {
  kind: ExtractKind;
  name: string;
  facts: Record<string, string>;
};

export type HeldAssetName = {
  id: string;
  kind: ExtractKind;
  name: string;
  trashedAt: string | null;
  deletedAt: string | null;
};

export function shownOnEpisode(asset: { deletedAt?: unknown; trashedAt?: unknown }): boolean {
  return asset.deletedAt == null && asset.trashedAt == null;
}

function storedPersonName(name: string): string | null {
  const stored = canonicalName(name);
  if (stored === "" || stored.length > 160) return null;
  return stored;
}

export function parseLibraryDraft(input: unknown): { draft: LibraryDraft } | { error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: libraryFieldMessage };
  }
  const kind = (input as { kind?: unknown }).kind;
  if (kind === "character") {
    const parsed = characterFields.safeParse(input);
    if (!parsed.success) return { error: libraryFieldMessage };
    const name = storedPersonName(parsed.data.name);
    if (!name) return { error: libraryFieldMessage };
    return {
      draft: {
        kind: "character",
        name,
        facts: {
          role: parsed.data.role,
          appearance: parsed.data.appearance,
          styling: parsed.data.styling,
        },
      },
    };
  }
  if (kind === "scene") {
    const parsed = sceneFields.safeParse(input);
    if (!parsed.success) return { error: libraryFieldMessage };
    return {
      draft: {
        kind: "scene",
        name: storedSceneName(parsed.data.location, parsed.data.time),
        facts: {
          location: parsed.data.location,
          time: parsed.data.time,
          description: parsed.data.description,
          lighting: parsed.data.lighting,
        },
      },
    };
  }
  if (kind === "prop") {
    const parsed = propFields.safeParse(input);
    if (!parsed.success) return { error: libraryFieldMessage };
    const name = storedPersonName(parsed.data.name);
    if (!name) return { error: libraryFieldMessage };
    return {
      draft: {
        kind: "prop",
        name,
        facts: {
          type: parsed.data.type,
          description: parsed.data.description,
          rank: parsed.data.rank,
        },
      },
    };
  }
  return { error: libraryFieldMessage };
}

function foldedSceneName(name: string): string {
  const marker = " · ";
  const index = name.lastIndexOf(marker);
  if (index < 0) return sceneMatchKey(name, "");
  return sceneMatchKey(name.slice(0, index), name.slice(index + marker.length));
}

function sameHeldName(kind: ExtractKind, stored: string, incoming: string): boolean {
  if (kind === "scene") {
    const key = foldedSceneName(incoming);
    return key !== sceneMatchKey("", "") && foldedSceneName(stored) === key;
  }
  const key = nearNameKey(incoming);
  return key !== "" && nearNameKey(stored) === key;
}

export function libraryNameBlock(
  kind: ExtractKind,
  name: string,
  held: readonly HeldAssetName[],
  exceptId: string | null,
): string | null {
  let trashed = false;
  let near = false;
  for (const row of held) {
    if (row.kind !== kind || row.deletedAt != null) continue;
    if (exceptId != null && row.id === exceptId) continue;
    const exact = row.name === name;
    if (!exact && !sameHeldName(kind, row.name, name)) continue;
    if (row.trashedAt != null) {
      trashed = true;
      continue;
    }
    if (exact) return activeNameMessage;
    near = true;
  }
  if (near) return projectNearNameMessage;
  return trashed ? trashedNameMessage : null;
}
