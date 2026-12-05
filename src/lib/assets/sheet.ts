export type SheetRole = "front" | "angle" | "still" | "voice_sample";

export type SheetFile = {
  id: string;
  role: SheetRole;
  storagePath: string;
  approved: boolean;
};

export const sheetFileName = "sheet";
export const portraitFileName = "portrait";
export const stillFileName = "still";

export function previewStoragePath(
  kind: "character" | "scene" | "prop",
  files: readonly { role: string; storagePath: string }[],
): string | null {
  const role = kind === "character" ? "front" : "still";
  const matches = files.filter((file) => file.role === role && !isPortraitPath(file.storagePath));
  const last = matches[matches.length - 1];
  return last?.storagePath ?? null;
}

export function isPortraitPath(storagePath: string): boolean {
  return storagePath.endsWith(`/${portraitFileName}`);
}

export function sheetStorageKey(parts: {
  organizationId: string;
  projectId: string;
  episodeId: string | null;
  jobId: string;
  fileName: string;
}): string {
  const episode = parts.episodeId && parts.episodeId.trim() !== "" ? parts.episodeId : "library";
  return `${parts.organizationId}/${parts.projectId}/${episode}/${parts.jobId}/${parts.fileName}`;
}

export function sheetReferenceIds(files: readonly SheetFile[]): string[] {
  return files
    .filter((file) => file.approved && (file.role === "front" || file.role === "angle"))
    .map((file) => file.id);
}

export function replaceCharacterSheet(files: readonly SheetFile[]): {
  files: SheetFile[];
  sheetApprovedAt: null;
} {
  return {
    files: files.map((file) => ({ ...file, approved: false })),
    sheetApprovedAt: null,
  };
}

export function approveCharacterSheet(
  files: readonly SheetFile[],
  now: string,
  angleId: string,
): { files: SheetFile[]; sheetApprovedAt: string | null } {
  const sheetFronts = files.filter((file) => file.role === "front" && !isPortraitPath(file.storagePath));
  const current = sheetFronts[sheetFronts.length - 1];
  if (!current) {
    return { files: files.map((file) => ({ ...file })), sheetApprovedAt: null };
  }

  const paired = files.some((file) => file.role === "angle" && file.storagePath === current.storagePath);
  const next: SheetFile[] = files.map((file) => {
    if (file.id === current.id) return { ...file, approved: true };
    if (file.role === "angle" && file.storagePath === current.storagePath) return { ...file, approved: true };
    return file;
  });
  if (!paired) {
    next.push({ id: angleId, role: "angle", storagePath: current.storagePath, approved: true });
  }

  const hasFront = next.some((file) => file.approved && file.role === "front");
  const hasAngle = next.some((file) => file.approved && file.role === "angle");
  return { files: next, sheetApprovedAt: hasFront && hasAngle ? now : null };
}

export function portraitNeedsSheet(files: readonly SheetFile[]): boolean {
  if (files.some((file) => file.role === "angle")) return false;
  if (files.some((file) => file.role === "front" && !isPortraitPath(file.storagePath))) return false;
  return files.some((file) => file.role === "front" && isPortraitPath(file.storagePath));
}

export function canApproveCharacterSheet(files: readonly SheetFile[]): boolean {
  return files.some((file) => file.role === "front" && !isPortraitPath(file.storagePath));
}

export function stillReferenceId(files: readonly SheetFile[]): string | null {
  const approved = files.filter((file) => file.approved && file.role === "still");
  const current = approved[approved.length - 1];
  return current ? current.id : null;
}

export function replaceAssetStill(files: readonly SheetFile[]): SheetFile[] {
  return files.map((file) => (file.role === "still" ? { ...file, approved: false } : file));
}

export function approveAssetStill(files: readonly SheetFile[]): SheetFile[] {
  const stills = files.filter((file) => file.role === "still");
  const current = stills[stills.length - 1];
  if (!current) return files.map((file) => ({ ...file }));
  return files.map((file) => {
    if (file.role !== "still") return file;
    return { ...file, approved: file.id === current.id };
  });
}

export function canApproveAssetStill(files: readonly SheetFile[]): boolean {
  const stills = files.filter((file) => file.role === "still");
  const current = stills[stills.length - 1];
  return Boolean(current && !current.approved);
}
