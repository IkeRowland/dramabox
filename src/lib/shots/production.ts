export const videoTitle = "Video production";
export const emptyField = "—";
export const playerTimecode = "0:00";
export const shotLengthLabel = "Shot length";
export const shotLengthHelp = "8\u201315s";
export const unsetModelLabel = "Not chosen";
export const takesEmptyLabel = "No takes yet.";
export const videoActionDisabledSuffix = " is unavailable until video production can run.";

export const videoFilters = [
  { label: "All", count: 0 },
  { label: "Missing video", count: 0 },
  { label: "Failed", count: 0 },
] as const;

export const videoMetrics = [
  { label: "Generating", count: 0, tone: "warning" },
  { label: "Done", count: 0, tone: "success" },
  { label: "Failed", count: 0, tone: "danger" },
] as const;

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
export const referenceTrayLabel = "Reference tray";
export const boundReferencesLabel = "Bound references";
export const takesLabel = "Takes";
export const generateLabel = "Generate";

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

export const storyboardNotReadyReason =
  "Storyboard breakdown comes after this episode has a character and a scene.";

export type ProductionReference = {
  id: string;
  name: string;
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
  placeName?: string | null;
  coverage?: string;
  earlierLock?: boolean;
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
  return `${unsetModelLabel} · ${shown}`;
}

export function videoActionName(label: string): string {
  return `${label}${videoActionDisabledSuffix}`;
}
