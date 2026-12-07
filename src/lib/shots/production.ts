import { grokVideoModelLabel } from "../jobs/generation-gate";
import { videoShotCanStart, type VideoBatchShot } from "./batch";

export const videoTitle = "Video production";
export const emptyField = "—";
export const playerTimecode = "0:00";
export const shotLengthLabel = "Shot length";
export const shotLengthHelp = "8\u201315s";
export const videoModelLabel = grokVideoModelLabel;
export const takesEmptyLabel = "No takes yet.";
export const videoActionDisabledSuffix = " is unavailable until video production can run.";

export type VideoFilterId = "all" | "missing-video" | "failed";

export type VideoListShot = {
  hasVideoFile?: boolean;
  latestClipStatus?: string | null;
};

const generatingStatuses = new Set(["queued", "running", "recoverable"]);

export function videoFilters<T extends VideoListShot>(shots: readonly T[]): {
  id: VideoFilterId;
  label: string;
  count: number;
}[] {
  return [
    { id: "all", label: "All", count: shots.length },
    {
      id: "missing-video",
      label: "Missing video",
      count: shots.filter((shot) => shot.hasVideoFile !== true).length,
    },
    {
      id: "failed",
      label: "Failed",
      count: shots.filter((shot) => shot.latestClipStatus === "failed").length,
    },
  ];
}

export function shotsForVideoFilter<T extends VideoListShot>(shots: readonly T[], filter: VideoFilterId): T[] {
  if (filter === "missing-video") return shots.filter((shot) => shot.hasVideoFile !== true);
  if (filter === "failed") return shots.filter((shot) => shot.latestClipStatus === "failed");
  return [...shots];
}

export function videoMetrics<T extends VideoListShot>(shots: readonly T[]): {
  label: string;
  count: number;
  tone: "warning" | "success" | "danger";
}[] {
  return [
    {
      label: "Generating",
      count: shots.filter((shot) => generatingStatuses.has(shot.latestClipStatus ?? "")).length,
      tone: "warning",
    },
    {
      label: "Done",
      count: shots.filter((shot) => shot.hasVideoFile === true).length,
      tone: "success",
    },
    {
      label: "Failed",
      count: shots.filter((shot) => shot.latestClipStatus === "failed").length,
      tone: "danger",
    },
  ];
}

export function newestClipFailureReason(
  jobs: readonly {
    stage: string;
    status: string;
    createdAt?: string | null;
    failureReason?: string | null;
  }[],
): string | null {
  const clips = jobs.filter((job) => job.stage === "motion" || job.stage === "video");
  if (clips.length === 0) return null;
  const dated = clips.flatMap((job) => {
    if (typeof job.createdAt !== "string" || job.createdAt === "") return [];
    return [job];
  });
  const newest =
    dated.length === 0
      ? clips[0]
      : [...dated].sort((left, right) => {
          const leftAt = left.createdAt ?? "";
          const rightAt = right.createdAt ?? "";
          return leftAt < rightAt ? 1 : leftAt > rightAt ? -1 : 0;
        })[0];
  if (!newest || newest.status !== "failed") return null;
  const reason = typeof newest.failureReason === "string" ? newest.failureReason.trim() : "";
  return reason === "" ? null : reason;
}

export function latestClipStatus(
  jobs: readonly { stage: string; status: string; createdAt?: string | null }[],
): string | null {
  const clips = jobs.filter((job) => job.stage === "motion" || job.stage === "video");
  if (clips.length === 0) return null;
  const dated = clips.flatMap((job) => {
    if (typeof job.createdAt !== "string" || job.createdAt === "") return [];
    return [{ status: job.status, createdAt: job.createdAt }];
  });
  if (dated.length === 0) return clips[0]?.status ?? null;
  dated.sort((left, right) => (left.createdAt < right.createdAt ? 1 : left.createdAt > right.createdAt ? -1 : 0));
  return dated[0]?.status ?? null;
}

export function hasMainVideoFile(jobs: readonly { stage: string; outputPath?: string | null }[]): boolean {
  return jobs.some(
    (job) =>
      (job.stage === "motion" || job.stage === "video") &&
      typeof job.outputPath === "string" &&
      job.outputPath.trim() !== "",
  );
}

export const videoActions = [
  { label: "Rebuild storyboard", primary: false },
  { label: "Batch prompts", primary: false },
  { label: "Select", primary: false },
  { label: "Batch videos", primary: true },
] as const;

export const shotFields = [
  "Description",
  "Atmosphere",
  "Shot type",
  "Camera angle",
  "Camera movement",
  "Screen direction",
] as const;

export const videoPromptLabel = "Video prompt";
export const cameraSideLabel = "Camera side";
export const lookTargetLabel = "Look target";
export const soundNoteLabel = "Sound note";
export const soundNoteHelp = "Mix direction. It is not sent to the video model.";

export function screenDirectionLine(
  performers: readonly { name: string; screenDirection: string | null }[] | undefined,
): string {
  if (!performers) return "";
  const parts: string[] = [];
  for (const performer of performers) {
    if (
      performer.screenDirection !== "left" &&
      performer.screenDirection !== "right" &&
      performer.screenDirection !== "camera"
    ) {
      continue;
    }
    parts.push(`${performer.name} ${performer.screenDirection}`);
  }
  return parts.join(", ");
}
export const referenceTrayLabel = "Reference tray";
export const boundReferencesLabel = "Bound references";
export const takesLabel = "Takes";
export const generateLabel = "Generate";
export const generateAgainLabel = "Generate again";

export function retryShotIds<
  T extends {
    id: string;
    latestVideoStatus?: string | null;
    videoTakes?: readonly { main: boolean }[];
  },
>(shots: readonly T[]): string[] {
  const ids: string[] = [];
  for (const shot of shots) {
    if (shot.latestVideoStatus !== "failed") continue;
    if ((shot.videoTakes ?? []).some((take) => take.main)) continue;
    ids.push(shot.id);
  }
  return ids;
}

export function aspectRatioLabel(value: unknown): string {
  return value === "16:9" || value === "9:16" ? value : emptyField;
}

export function videoStatsLine(shotCount: number, totalSeconds: number, aspectRatio: string): string {
  const shots = Number.isFinite(shotCount) ? Math.max(0, Math.trunc(shotCount)) : 0;
  const seconds = Number.isFinite(totalSeconds) ? totalSeconds : 0;
  const shown = Number.isInteger(seconds) ? String(seconds) : String(seconds);
  return `${shots} shots · ${shown}s · ${aspectRatio}`;
}

const openStoryboardStatuses = new Set(["queued", "running", "recoverable"]);

export function rebuildStoryboardEnabled(ready: boolean, statuses: readonly string[]): boolean {
  if (!ready) return false;
  return !statuses.some((status) => openStoryboardStatuses.has(status));
}

export function shotNumberLabel(number: number): string {
  const safe = Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0;
  return `Shot ${String(safe).padStart(2, "0")}`;
}

export function shotDurationLabel(durationMs: number): string {
  const seconds = Number.isFinite(durationMs) ? durationMs / 1000 : 0;
  const shown = Number.isInteger(seconds) ? String(seconds) : String(seconds);
  return `${shown}s`;
}

export function spokenLineText(name: string, text: string): string {
  return `${name} says: "${text}"`;
}

export function firstPictureLine(description: string): string {
  const line = description.split("\n").find((item) => item.trim() !== "") ?? "";
  const match = /^Sub-shot \d+\. (.*)$/.exec(line.trim());
  if (!match) return line.trim();
  const picture = match[1].trim();
  return picture === "" ? line.trim() : picture;
}

function boundIds(ids: readonly string[]): number {
  return ids.filter((id) => id.trim() !== "").length;
}

export function referenceCount(input: {
  characterIds: readonly string[];
  sceneAssetId: string | null;
  propIds: readonly string[];
}): number {
  const scene = input.sceneAssetId !== null && input.sceneAssetId.trim() !== "" ? 1 : 0;
  return boundIds(input.characterIds) + scene + boundIds(input.propIds);
}

export function referenceCountLabel(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  return safe === 1 ? "1 reference" : `${safe} references`;
}

export const storyboardNotReadyReason =
  "Storyboard breakdown comes after this episode has a character and a scene.";

export type ProductionReference = {
  id: string;
  name: string;
  fileId?: string | null;
  blocked?: boolean;
  blockReason?: string | null;
};

export type ProductionTrayRef = {
  id: string;
  kind: "first_frame" | "last_frame" | "image" | "video" | "audio";
  assetFileId: string | null;
  blocked: boolean;
  blockReason: string | null;
};

export type ProductionPerformer = {
  assetId: string;
  name: string;
  screenDirection: "left" | "right" | "camera" | null;
  lookTarget: string | null;
};

export type ProductionShot = {
  id: string;
  number: number;
  description: string;
  atmosphere: string;
  shotType: string;
  cameraAngle: string;
  cameraMovement: string;
  durationMs: number;
  videoPrompt: string | null;
  spokenLines: readonly string[];
  references: readonly ProductionReference[];
  tray?: readonly ProductionTrayRef[];
  referenceCount?: number;
  hasVideoFile?: boolean;
  latestClipStatus?: string | null;
  latestVideoStatus?: string | null;
  clipFailureReason?: string | null;
  placeName?: string | null;
  coverage?: string;
  earlierLock?: boolean;
  cameraSide?: "a" | "b" | null;
  soundCue?: string | null;
  performers?: readonly ProductionPerformer[];
  blockReason?: string | null;
  directionOverride?: boolean;
  coverageOverride?: boolean;
  status?: "draft" | "blocked" | "ready" | "still_approved" | "motion_accepted" | "picture_ready";
  characterSheetApprovedAt?: readonly (string | null)[];
  sceneHasApprovedStill?: boolean;
  stillTake?: { id: string; approved: boolean } | null;
  motionTake?: { id: string; approved: boolean; stillTakeId?: string | null } | null;
  videoTakes?: readonly { id: string; main: boolean; failureReason: string | null }[];
  videoSrc?: string | null;
};

export const earlierLockNotice = "Built from an earlier lock.";

export function builtFromEarlierLock(
  jobRevisionId: string | null | undefined,
  currentRevisionId: string | null,
): boolean {
  if (jobRevisionId === undefined) return false;
  return jobRevisionId !== currentRevisionId;
}

export function filterCountLabel(label: string, count: number): string {
  return `${label} ${count}`;
}

export function inspectorFooter(resolution: string): string {
  const shown = resolution.trim() === "" ? emptyField : resolution.trim();
  return `${videoModelLabel} · ${shown}`;
}

export function videoActionName(label: string): string {
  return `${label}${videoActionDisabledSuffix}`;
}

export function batchVideosEnabled(shots: readonly VideoBatchShot[]): boolean {
  return shots.some((shot) => videoShotCanStart(shot));
}
