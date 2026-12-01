export const videoTitle = "Video production";
export const emptyField = "—";
export const playerTimecode = "0:00";
export const shotLengthLabel = "Shot length";
export const shotLengthHelp = "4–15s";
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

export function videoStatsLine(aspectRatio: string): string {
  return `0 shots · 0s · ${aspectRatio}`;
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
