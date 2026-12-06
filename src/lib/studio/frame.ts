import type { ExtractKind, JobStage, JobStatus } from "../domain/job";

export type FrameStagePath = "/raw" | "/script" | "/assets" | "/shots" | "/merge";

export type FrameEpisode = {
  rawText: string;
  scriptLockedAt: string | null;
  status: "draft" | "locked" | "done";
  hasCharacter?: boolean;
  hasScene?: boolean;
};

export type RailStageId = "script" | "assets" | "shots" | "merge";

export type RailGroupLabel = "Script" | "Production" | "Export";

export type RailMarker = "complete" | "current" | "blocked" | "upcoming";

export type RailRowModel = {
  id: RailStageId;
  group: RailGroupLabel;
  label: string;
  href: string;
  marker: RailMarker;
  open: boolean;
};

export type ProgressSegmentId = "script" | "assets" | "video" | "export";

export type ProgressSegment = {
  id: ProgressSegmentId;
  label: "Script" | "Asset production" | "Video production" | "Export";
  state: "empty" | "filled" | "current";
};

export const railCollapsedStorageKey = "dramabox.studio.railCollapsed";

export const emptyTasksCopy = "No jobs on this episode yet.";

export const jobPollIntervalMs = 3000;

export const modelMenuRows = ["Not chosen"] as const;

const railCatalog: Array<{
  group: RailGroupLabel;
  id: RailStageId;
  label: string;
  path: "/script" | "/assets" | "/shots" | "/merge";
}> = [
  { group: "Script", id: "script", label: "Script", path: "/script" },
  { group: "Production", id: "assets", label: "Asset production", path: "/assets" },
  { group: "Production", id: "shots", label: "Video production", path: "/shots" },
  { group: "Export", id: "merge", label: "Merge and export", path: "/merge" },
];

const progressCatalog: Array<{
  id: ProgressSegmentId;
  label: ProgressSegment["label"];
  stages: readonly RailStageId[];
}> = [
  { id: "script", label: "Script", stages: ["script"] },
  { id: "assets", label: "Asset production", stages: ["assets"] },
  { id: "video", label: "Video production", stages: ["shots"] },
  { id: "export", label: "Export", stages: ["merge"] },
];

const jobStageLabels: Record<JobStage, string> = {
  rewrite: "Rewrite",
  extract: "Extract",
  sheet: "Sheet",
  still: "Still",
  motion: "Motion",
  video: "Video",
  voice: "Voice",
  lipsync: "Lip-sync",
  ingest: "Ingest",
  merge: "Merge",
  prompt: "Still prompt",
  storyboard: "Storyboard",
  beats: "Beats",
};

const jobStatusWords: Record<JobStatus, string> = {
  queued: "Queued",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  blocked: "Blocked",
  recoverable: "Recoverable",
};

function idFor(stagePath: FrameStagePath): RailStageId {
  if (stagePath === "/raw") return "script";
  const row = railCatalog.find((item) => item.path === stagePath);
  if (!row) return "script";
  return row.id;
}

export function isStageComplete(id: RailStageId, episode: FrameEpisode): boolean {
  if (episode.status === "done") return true;
  if (id === "script") return episode.scriptLockedAt !== null;
  return false;
}

export function videoProductionReady(episode: FrameEpisode): boolean {
  return episode.scriptLockedAt !== null && episode.hasCharacter === true && episode.hasScene === true;
}

export function isStageBlocked(id: RailStageId, episode: FrameEpisode): boolean {
  if (episode.status === "done") return false;
  if (id === "script") return false;
  if (id === "assets") return episode.scriptLockedAt === null;
  if (id === "shots") return !videoProductionReady(episode);
  return !isStageComplete("shots", episode);
}

export function currentStageId(episode: FrameEpisode): RailStageId | null {
  for (const row of railCatalog) {
    if (!isStageComplete(row.id, episode) && !isStageBlocked(row.id, episode)) {
      return row.id;
    }
  }
  return null;
}

export function rowMarker(id: RailStageId, episode: FrameEpisode): RailMarker {
  if (isStageComplete(id, episode)) return "complete";
  if (currentStageId(episode) === id) return "current";
  if (isStageBlocked(id, episode)) return "blocked";
  return "upcoming";
}

export function railRows(episodeId: string, stagePath: FrameStagePath, episode: FrameEpisode): RailRowModel[] {
  const openId = idFor(stagePath);
  return railCatalog.map((row) => ({
    id: row.id,
    group: row.group,
    label: row.label,
    href: `/episodes/${episodeId}${row.path}`,
    marker: rowMarker(row.id, episode),
    open: row.id === openId,
  }));
}

export function railGroups(rows: readonly RailRowModel[]): Array<{ label: RailGroupLabel; rows: RailRowModel[] }> {
  const groups: Array<{ label: RailGroupLabel; rows: RailRowModel[] }> = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (!last || last.label !== row.group) {
      groups.push({ label: row.group, rows: [row] });
    } else {
      last.rows.push(row);
    }
  }
  return groups;
}

export function progressSegments(stagePath: FrameStagePath, episode: FrameEpisode): ProgressSegment[] {
  const current = currentStageId(episode);
  const open = idFor(stagePath);
  return progressCatalog.map((segment) => {
    const complete = segment.stages.every((id) => isStageComplete(id, episode));
    const holdsCurrent = current !== null && segment.stages.includes(current);
    if (holdsCurrent) return { id: segment.id, label: segment.label, state: "current" };
    if (complete && current === null && segment.stages.includes(open)) {
      return { id: segment.id, label: segment.label, state: "current" };
    }
    if (complete) return { id: segment.id, label: segment.label, state: "filled" };
    return { id: segment.id, label: segment.label, state: "empty" };
  });
}

export function phaseLabel(stagePath: FrameStagePath): RailGroupLabel {
  return railCatalog.find((row) => row.path === stagePath)?.group ?? "Script";
}

export function stageLine(stagePath: FrameStagePath): string {
  if (stagePath === "/raw") return "Stage · Script";
  const label = railCatalog.find((row) => row.path === stagePath)?.label ?? "Script";
  return `Stage · ${label}`;
}

export function isLastEpisode(position: number, maxPosition: number | null): boolean {
  return maxPosition !== null && Number.isFinite(maxPosition) && position === maxPosition;
}

export function episodePillLabel(position: number, episodeCount: number | null): string {
  const safePosition = Number.isFinite(position) && position > 0 ? Math.trunc(position) : 1;
  if (episodeCount === null || !Number.isFinite(episodeCount) || episodeCount <= 0) {
    return `Episode ${safePosition}`;
  }
  return `Episode ${safePosition} of ${Math.trunc(episodeCount)}`;
}

export function studioCountLine(characters: number, shots: number): string {
  const characterCount = Number.isFinite(characters) && characters > 0 ? Math.trunc(characters) : 0;
  const shotCount = Number.isFinite(shots) && shots > 0 ? Math.trunc(shots) : 0;
  return `${characterCount} characters · ${shotCount} shots`;
}

export function sandboxPillLabel(sum: number | null): string {
  if (sum === null || !Number.isFinite(sum)) return "Credits could not be loaded.";
  return `Sandbox ${sum}`;
}

export function jobStageLabel(stage: JobStage, extractKind?: ExtractKind | null): string {
  if (stage === "extract") {
    if (extractKind === "character") return "Extract characters";
    if (extractKind === "scene") return "Extract scenes";
    if (extractKind === "prop") return "Extract props";
    return "Extract";
  }
  if (stage === "prompt") return "Still prompt";
  return jobStageLabels[stage];
}

export function jobStatusWord(status: JobStatus): string {
  return jobStatusWords[status];
}

export function byNewest<T extends { createdAt: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((left, right) => {
    if (left.createdAt === right.createdAt) return 0;
    return left.createdAt < right.createdAt ? 1 : -1;
  });
}

export function readRailCollapsed(storage: { getItem(key: string): string | null }): boolean {
  try {
    return storage.getItem(railCollapsedStorageKey) === "1";
  } catch {
    return false;
  }
}

export function writeRailCollapsed(
  storage: { setItem(key: string, value: string): void },
  collapsed: boolean,
): void {
  storage.setItem(railCollapsedStorageKey, collapsed ? "1" : "0");
}
