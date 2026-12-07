export const filmsTitle = "Films";
export const filmCountLabel = "0";
export const filmEmptyCopy = "No film yet. Select generated shots below, then merge.";
export const shotsTitle = "Shots";
export const shotsReadyLabel = "0/0";
export const markDoneLabel = "Mark done";
export const undoDoneLabel = "Undo done";
export const markDoneClosedCopy = "Mark done stays closed until the film can be finished.";
export const markDoneMissingClipCopy = "An on-camera shot has no clip.";
export const markDoneMissingSpeechCopy = "An off-camera line has no speech clip.";
export const refreshLabel = "Refresh";
export const clearSelectionLabel = "Clear selection";
export const selectEligibleLabel = "Select eligible";
export const playFilmLabel = "Play";
export const downloadFilmLabel = "Download";
export const matchedPictureLabel = "Matched picture";
export const matchedLoudnessLabel = "Matched loudness";
export const retryMergeLabel = "Retry";
export const mergeActionDisabledSuffix = " is unavailable until a generated shot exists.";
export const mergeStartFailedCopy = "The film could not be started.";
export const musicBedLabel = "Music";
export const effectsBedLabel = "Effects";
export const roomBedLabel = "Room";
export const roomNoneLabel = "Room: none";
export const attachBedLabel = "Attach";
export const addTitleLabel = "Add title";
export const titleTextLabel = "Text";
export const titleStartLabel = "Start";
export const titleEndLabel = "End";
export const titlePlacementLabel = "Placement";
export const saveTitleLabel = "Save title";
export const captionsTitle = "Captions";
export const saveCaptionLabel = "Save caption";
export const downloadCaptionsLabel = "Captions";

export function mergeSelectedLabel(selected: number): string {
  const count = Number.isFinite(selected) && selected > 0 ? Math.trunc(selected) : 0;
  return `Merge selected (${count})`;
}

export function mergeActionName(label: string): string {
  return `${label}${mergeActionDisabledSuffix}`;
}

export function filmCountText(count: number): string {
  const safe = Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0;
  return safe === 0 ? filmCountLabel : String(safe);
}

export function shotsReadyText(ready: number, total: number): string {
  const safeReady = Number.isFinite(ready) && ready > 0 ? Math.trunc(ready) : 0;
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.trunc(total) : 0;
  if (safeReady === 0 && safeTotal === 0) return shotsReadyLabel;
  return `${safeReady}/${safeTotal}`;
}

export function mergeConfirmCopy(selected: number): string {
  const count = Number.isFinite(selected) && selected > 0 ? Math.trunc(selected) : 0;
  return `Merge ${count} shots. This does not call Grok.`;
}

export function filmPlayPath(episodeId: string, mergeId: string): string {
  return `/api/episodes/${episodeId}/films/${mergeId}`;
}

export function filmDownloadPath(episodeId: string, mergeId: string): string {
  return `${filmPlayPath(episodeId, mergeId)}?download=1`;
}

export function captionDownloadPath(episodeId: string, mergeId: string): string {
  return `${filmPlayPath(episodeId, mergeId)}/captions`;
}

export function mergeDurationLabel(durationMs: number): string {
  const seconds = Number.isFinite(durationMs) ? durationMs / 1000 : 0;
  const shown = Number.isInteger(seconds) ? String(seconds) : String(seconds);
  return `${shown}s`;
}

export function shotNumberCode(number: number): string {
  const safe = Number.isFinite(number) && number > 0 ? Math.trunc(number) : 0;
  return String(safe).padStart(2, "0");
}

export function oneDescriptionLine(description: string): string {
  const line = description.split("\n").find((item) => item.trim() !== "") ?? "";
  const match = /^Sub-shot \d+\. (.*)$/.exec(line.trim());
  if (!match) return line.trim();
  const picture = match[1]?.trim() ?? "";
  return picture === "" ? line.trim() : picture;
}
