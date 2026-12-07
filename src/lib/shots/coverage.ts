export function shotIsDraft(input: {
  sheetApprovedAt: readonly (string | null)[];
  sceneHasApprovedStill: boolean;
}): boolean {
  const missingSheet = input.sheetApprovedAt.some((value) => value === null || value.trim() === "");
  if (missingSheet) return true;
  if (!input.sceneHasApprovedStill) return true;
  return false;
}

export const openOnTheRoom = "Open on the room.";
export const repeatsPreviousAngle = "This repeats the previous angle.";

export type CoverageSegment = {
  id: string;
  number: number;
  sceneAssetId: string | null;
  shotType: string;
  cameraAngle: string;
};

export type CoverageBlock = {
  shotId: string;
  reason: string | null;
};

export type CoverageInput = CoverageSegment & {
  status: string;
  blockReason: string | null;
  coverageOverride: boolean;
  draft: boolean;
};

export type CoverageWrite = {
  shotId: string;
  status: "draft" | "blocked" | "ready";
  blockReason: string | null;
  coverageOverride: boolean;
};

const laterStatuses = new Set(["still_approved", "motion_accepted", "picture_ready"]);

export function isCoverageReason(reason: string | null | undefined): boolean {
  return reason === openOnTheRoom || reason === repeatsPreviousAngle;
}

function sceneKey(sceneAssetId: string | null): string | null {
  if (sceneAssetId === null) return null;
  const trimmed = sceneAssetId.trim();
  return trimmed === "" ? null : trimmed;
}

function byNumber(left: CoverageSegment, right: CoverageSegment): number {
  if (left.number !== right.number) return left.number - right.number;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  return 0;
}

function closeUp(shotType: string): boolean {
  return shotType.trim().toLowerCase().includes("close");
}

export function coverageBlock(segments: readonly CoverageSegment[]): CoverageBlock[] {
  const reasons = new Map<string, string>();
  const scenes = new Map<string, CoverageSegment[]>();
  for (const segment of segments) {
    const scene = sceneKey(segment.sceneAssetId);
    if (scene === null) continue;
    const list = scenes.get(scene) ?? [];
    list.push(segment);
    scenes.set(scene, list);
  }
  for (const group of scenes.values()) {
    const ordered = [...group].sort(byNumber);
    const first = ordered[0];
    if (first && closeUp(first.shotType)) reasons.set(first.id, openOnTheRoom);
    for (let index = 0; index < ordered.length - 1; index += 1) {
      const current = ordered[index];
      const next = ordered[index + 1];
      if (!current || !next || next.number !== current.number + 1) continue;
      if (current.shotType.trim() !== next.shotType.trim()) continue;
      if (current.cameraAngle.trim() !== next.cameraAngle.trim()) continue;
      if (!reasons.has(current.id)) reasons.set(current.id, repeatsPreviousAngle);
      if (!reasons.has(next.id)) reasons.set(next.id, repeatsPreviousAngle);
    }
  }
  return segments.map((segment) => ({
    shotId: segment.id,
    reason: reasons.get(segment.id) ?? null,
  }));
}

function writableStatus(status: string): status is CoverageWrite["status"] {
  return status === "draft" || status === "blocked" || status === "ready";
}

function nextCoverage(
  shot: CoverageInput,
  reason: string | null,
): Omit<CoverageWrite, "shotId"> | null {
  if (reason) {
    return {
      status: shot.draft ? "draft" : "blocked",
      blockReason: reason,
      coverageOverride: shot.coverageOverride,
    };
  }
  if (!isCoverageReason(shot.blockReason) && !shot.coverageOverride) return null;
  const clearing = isCoverageReason(shot.blockReason);
  const status = clearing
    ? shot.draft || shot.status !== "ready"
      ? "draft"
      : "ready"
    : writableStatus(shot.status)
      ? shot.status
      : "draft";
  return {
    status,
    blockReason: clearing ? null : shot.blockReason,
    coverageOverride: false,
  };
}

export function coverageWrites(shots: readonly CoverageInput[]): CoverageWrite[] {
  const reasons = new Map(coverageBlock(shots).map((block) => [block.shotId, block.reason]));
  const writes: CoverageWrite[] = [];
  for (const shot of shots) {
    if (laterStatuses.has(shot.status) || !writableStatus(shot.status)) continue;
    const next = nextCoverage(shot, reasons.get(shot.id) ?? null);
    if (!next) continue;
    if (
      next.status === shot.status &&
      next.blockReason === shot.blockReason &&
      next.coverageOverride === shot.coverageOverride
    ) {
      continue;
    }
    writes.push({ shotId: shot.id, ...next });
  }
  return writes;
}
