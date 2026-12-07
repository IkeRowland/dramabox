import type { Fact } from "../domain/fact";
import { spanCoversScene } from "../facts/span";
import { sortFacts } from "../facts/rewrite-prompt";

export const frameAspectMismatch = "That frame does not match the project aspect ratio.";
export const blockedChipWord = "Blocked";

export type ShotRefKind = "first_frame" | "last_frame" | "image" | "video" | "audio";

export type ShotTrayItem = {
  id: string;
  kind: ShotRefKind;
  assetFileId: string | null;
  blocked: boolean;
  blockReason: string | null;
};

export type FrameChoice = {
  id: string;
  label: string;
};

export type VideoReference = {
  id: string;
  kind: ShotRefKind;
  assetFileId?: string | null;
  storagePath?: string | null;
  blocked: boolean;
};

const kindRank: Record<ShotRefKind, number> = {
  first_frame: 0,
  last_frame: 1,
  image: 2,
  video: 3,
  audio: 4,
};

export function frameUploadDecision(input: {
  aspectRatio: string;
  projectAspectRatio: string;
}): { ok: true } | { ok: false; message: string } {
  const declared = input.aspectRatio.trim();
  const project = input.projectAspectRatio.trim();
  if ((declared === "16:9" || declared === "9:16") && declared === project) return { ok: true };
  return { ok: false, message: frameAspectMismatch };
}

export function approvedFrameFile(file: { approved: boolean; role: string } | null | undefined): boolean {
  if (!file?.approved) return false;
  return file.role === "still" || file.role === "front" || file.role === "angle";
}

export function referenceFactBlock(input: {
  subject: string;
  styling?: string | null;
  description?: string | null;
  facts: readonly Fact[];
  sceneNumber?: string | null;
}): { blocked: boolean; blockReason: string | null } {
  const subject = input.subject.trim();
  if (subject === "") return { blocked: false, blockReason: null };
  const styling = input.styling ?? "";
  const description = input.description ?? "";
  const text = `${styling}\n${description}`;
  const covering = sortFacts(
    input.facts.filter((fact) => {
      if (fact.subject.trim() !== subject) return false;
      if (fact.kind !== "wardrobe" && fact.kind !== "prop") return false;
      return spanCoversScene(fact, input.sceneNumber);
    }),
  );
  for (const fact of covering) {
    const statement = fact.statement.trim();
    if (statement === "") continue;
    if (text.includes(statement)) continue;
    return {
      blocked: true,
      blockReason: `This reference contradicts ${fact.subject}: ${fact.statement}`,
    };
  }
  return { blocked: false, blockReason: null };
}

export function referenceFileId(ref: {
  id: string;
  assetFileId?: string | null;
  storagePath?: string | null;
}): string | null {
  const assetFileId = ref.assetFileId?.trim() ?? "";
  if (assetFileId !== "") return assetFileId;
  const storagePath = ref.storagePath?.trim() ?? "";
  if (storagePath !== "") {
    const segment = storagePath.split("/").pop()?.trim() ?? "";
    if (segment !== "") return segment;
  }
  const id = ref.id.trim();
  return id === "" ? null : id;
}

export function videoReferenceIds(refs: readonly VideoReference[]): string[] {
  const ordered = refs
    .map((ref, index) => ({ ref, index }))
    .sort((left, right) => {
      const rank = kindRank[left.ref.kind] - kindRank[right.ref.kind];
      if (rank !== 0) return rank;
      return left.index - right.index;
    });
  const ids: string[] = [];
  for (const { ref } of ordered) {
    if (ref.blocked) continue;
    const fileId = referenceFileId(ref);
    if (fileId) ids.push(fileId);
  }
  return ids;
}

export function spokenLineInsertForReference(ref: { kind: ShotRefKind }): null {
  if (ref.kind === "audio") return null;
  return null;
}

export function shotReferenceStoragePath(input: {
  organizationId: string;
  projectId: string;
  episodeId: string;
  shotId: string;
  fileId: string;
}): string {
  return `${input.organizationId}/${input.projectId}/${input.episodeId}/${input.shotId}/${input.fileId}`;
}

export function approvedImageFileId(
  kind: "character" | "scene" | "prop",
  files: readonly { id: string; role: string; approved: boolean }[],
): string | null {
  const approved = files.filter((file) => file.approved);
  if (kind === "character") {
    return approved.find((file) => file.role === "front")?.id ?? approved.find((file) => file.role === "angle")?.id ?? null;
  }
  return approved.find((file) => file.role === "still")?.id ?? null;
}

export function imageFileIdsForAssets(
  assets: readonly { id: string; kind: "character" | "scene" | "prop" }[],
  files: readonly { id: string; assetId: string; role: string; approved: boolean }[],
): Map<string, string> {
  const ids = new Map<string, string>();
  for (const asset of assets) {
    const fileId = approvedImageFileId(
      asset.kind,
      files.filter((file) => file.assetId === asset.id),
    );
    if (fileId) ids.set(asset.id, fileId);
  }
  return ids;
}

const roleLabel = {
  front: "Front",
  angle: "Angle",
  still: "Still",
} as const;

export function frameChoiceList(
  assets: readonly { id: string; name: string }[],
  files: readonly { id: string; assetId: string; role: string; approved: boolean }[],
): FrameChoice[] {
  const names = new Map(assets.map((asset) => [asset.id, asset.name]));
  const choices: FrameChoice[] = [];
  for (const file of files) {
    if (!approvedFrameFile(file)) continue;
    const name = names.get(file.assetId);
    if (!name) continue;
    const role = file.role === "front" || file.role === "angle" || file.role === "still" ? roleLabel[file.role] : file.role;
    choices.push({ id: file.id, label: `${name} ${role}` });
  }
  return choices;
}

export function boundAssetChip(input: {
  episodeId: string;
  name: string;
  fileId?: string | null;
}): { name: string; blocked: boolean; href: string; word: "Blocked" | null } {
  const fileId = typeof input.fileId === "string" ? input.fileId.trim() : "";
  const blocked = fileId === "";
  return {
    name: input.name,
    blocked,
    href: `/episodes/${input.episodeId}/assets`,
    word: blocked ? blockedChipWord : null,
  };
}

export function trayChipLabel(kind: ShotRefKind): string {
  if (kind === "first_frame") return "First frame";
  if (kind === "last_frame") return "Last frame";
  if (kind === "image") return "Image";
  if (kind === "video") return "Video";
  return "Audio";
}
