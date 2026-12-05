import { z } from "zod";

const assetMark = z.strictObject({ assetId: z.uuid() });
const packMark = z.strictObject({ promptPackId: z.uuid() });
const copyBody = z.strictObject({
  projectId: z.uuid(),
  favoriteId: z.uuid(),
});

export const assetFileRoles = ["front", "angle", "still", "voice_sample"] as const;

export type AssetFileRole = (typeof assetFileRoles)[number];
export type AssetKind = "character" | "scene" | "prop";

export type FavoriteMark = { assetId: string } | { promptPackId: string };

export type SourceAssetFile = {
  id: string;
  role: AssetFileRole;
  storagePath: string;
  approved: boolean;
};

export type SourceAsset = {
  id: string;
  kind: AssetKind;
  name: string;
  facts: Record<string, unknown>;
  prompt: string;
  promptStale: boolean;
  sheetApprovedAt: string | null;
  files: SourceAssetFile[];
};

export type AssetCopyFile = {
  id: string;
  role: AssetFileRole;
  storagePath: string;
  approved: boolean;
  sourcePath: string;
};

export type AssetCopy = {
  id: string;
  projectId: string;
  organizationId: string;
  kind: AssetKind;
  name: string;
  facts: Record<string, unknown>;
  prompt: string;
  promptStale: boolean;
  sheetApprovedAt: string | null;
  files: AssetCopyFile[];
};

export type SourcePromptPack = {
  id: string;
  name: string;
  body: string;
};

export type PromptPackCopy = {
  id: string;
  organizationId: string;
  name: string;
  body: string;
  sourceId: string;
};

export type StoredFavorite = {
  id: string;
  organizationId: string;
  assetId: string | null;
  promptPackId: string | null;
  assetName: string | null;
  assetKind: string | null;
  packName: string | null;
};

export type FavoriteChoice = {
  id: string;
  label: string;
};

const kindLabels: Record<AssetKind, string> = {
  character: "Character",
  scene: "Scene",
  prop: "Prop",
};

export function parseFavoriteMark(body: unknown): FavoriteMark | null {
  const asset = assetMark.safeParse(body);
  if (asset.success) return { assetId: asset.data.assetId };
  const pack = packMark.safeParse(body);
  if (pack.success) return { promptPackId: pack.data.promptPackId };
  return null;
}

export function parseFavoriteCopy(body: unknown): { projectId: string; favoriteId: string } | null {
  const parsed = copyBody.safeParse(body);
  return parsed.success ? parsed.data : null;
}

export function isAssetFileRole(value: string): value is AssetFileRole {
  return (assetFileRoles as readonly string[]).includes(value);
}

export function isAssetKind(value: string): value is AssetKind {
  return value === "character" || value === "scene" || value === "prop";
}

export function productionLibraryPath(input: {
  organizationId: string;
  projectId: string;
  assetId: string;
  fileId: string;
}): string {
  return `${input.organizationId}/${input.projectId}/library/${input.assetId}/${input.fileId}`;
}

export function describeAssetCopy(
  source: SourceAsset,
  target: { organizationId: string; projectId: string },
  createId: () => string,
): AssetCopy {
  const id = createId();
  const files = source.files.map((file) => {
    const fileId = createId();
    return {
      id: fileId,
      role: file.role,
      approved: file.approved,
      sourcePath: file.storagePath,
      storagePath: productionLibraryPath({
        organizationId: target.organizationId,
        projectId: target.projectId,
        assetId: id,
        fileId,
      }),
    };
  });
  return {
    id,
    projectId: target.projectId,
    organizationId: target.organizationId,
    kind: source.kind,
    name: source.name,
    facts: structuredClone(source.facts),
    prompt: source.prompt,
    promptStale: source.promptStale,
    sheetApprovedAt: source.sheetApprovedAt,
    files,
  };
}

export function describePromptPackCopy(
  source: SourcePromptPack,
  organizationId: string,
  createId: () => string,
): PromptPackCopy {
  return {
    id: createId(),
    organizationId,
    name: source.name,
    body: source.body,
    sourceId: source.id,
  };
}

export function favoritesForOrganization<T extends { organizationId: string }>(
  rows: readonly T[],
  organizationId: string,
): T[] {
  return rows.filter((row) => row.organizationId === organizationId);
}

export function projectAssetList<T extends { projectId: string }>(
  assets: readonly T[],
  projectId: string,
): T[] {
  return assets.filter((asset) => asset.projectId === projectId);
}

export function organizationFavoriteList<T extends { organizationId: string }>(
  rows: readonly T[],
  organizationId: string,
): T[] {
  return rows.filter((row) => row.organizationId === organizationId);
}

function relatedRecord(value: unknown): Record<string, unknown> | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  return row as Record<string, unknown>;
}

export function readStoredFavorite(row: unknown): StoredFavorite | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  if (typeof record.id !== "string" || typeof record.organization_id !== "string") return null;
  const assetId = typeof record.asset_id === "string" ? record.asset_id : null;
  const promptPackId = typeof record.prompt_pack_id === "string" ? record.prompt_pack_id : null;
  if ((assetId === null) === (promptPackId === null)) return null;
  const asset = relatedRecord(record.assets);
  const pack = relatedRecord(record.prompt_packs);
  return {
    id: record.id,
    organizationId: record.organization_id,
    assetId,
    promptPackId,
    assetName: asset && typeof asset.name === "string" ? asset.name : null,
    assetKind: asset && typeof asset.kind === "string" ? asset.kind : null,
    packName: pack && typeof pack.name === "string" ? pack.name : null,
  };
}

export function favoriteChoiceLabel(row: StoredFavorite): string | null {
  if (row.assetId && row.assetName && row.assetKind && isAssetKind(row.assetKind)) {
    return `${kindLabels[row.assetKind]} · ${row.assetName}`;
  }
  if (row.promptPackId && row.packName) return `Prompt pack · ${row.packName}`;
  return null;
}

export function favoriteChoices(rows: readonly StoredFavorite[], organizationId: string): FavoriteChoice[] {
  const choices: FavoriteChoice[] = [];
  for (const row of favoritesForOrganization(rows, organizationId)) {
    const label = favoriteChoiceLabel(row);
    if (!label) continue;
    choices.push({ id: row.id, label });
  }
  return choices;
}
