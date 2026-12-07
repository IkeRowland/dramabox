import { grokKeyRequiredMessage, planRequiredMessage } from "../jobs/generation-gate";
import { isCoverageReason, shotIsDraft } from "./coverage";
import { isEyelineReason } from "./direction";
import { isReferenceStateReason } from "./scene-state";

export type VideoBatchShot = {
  id: string;
  number: number;
  durationMs: number;
  status?: string;
  blockReason?: string | null;
  directionOverride?: boolean;
  coverageOverride?: boolean;
  characterSheetApprovedAt?: readonly (string | null)[];
  sceneHasApprovedStill?: boolean;
};

export const videoBatchTitle = "Generate videos";
export const videoBatchBillLine = "xAI bills your Grok account.";
export const videoCapRefusal = "Too many jobs are already running.";

const stopRefusals = [planRequiredMessage, grokKeyRequiredMessage, videoCapRefusal];

export function videoBatchCountLine(count: number): string {
  const shown = Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0;
  return shown === 1 ? "1 shot" : `${shown} shots`;
}

export function videoBatchTrimLine(start: number, total: number): string {
  const begun = Number.isFinite(start) ? Math.max(0, Math.trunc(start)) : 0;
  const all = Number.isFinite(total) ? Math.max(0, Math.trunc(total)) : 0;
  return `${begun} of ${all} will start. The rest wait for a free job slot.`;
}

export function runningJobsLine(running: number, cap: number): string {
  const jobs = Number.isFinite(running) ? Math.max(0, Math.trunc(running)) : 0;
  const limit = Number.isFinite(cap) ? Math.max(0, Math.trunc(cap)) : 0;
  return `Running ${jobs} of ${limit}.`;
}

export function videoBatchSecondsLabel(seconds: number): string {
  const safe = Number.isFinite(seconds) ? seconds : 0;
  const shown = Number.isInteger(safe) ? String(safe) : String(safe);
  return `${shown}s`;
}

export function videoBatchSlots(running: number, cap: number): number {
  if (!Number.isFinite(running) || !Number.isFinite(cap)) return 0;
  return Math.max(0, Math.trunc(cap) - Math.max(0, Math.trunc(running)));
}

export function videoBatchAtCap(running: number, cap: number): boolean {
  if (!Number.isFinite(running) || !Number.isFinite(cap)) return true;
  return Math.max(0, Math.trunc(running)) >= Math.trunc(cap);
}

export function videoShotCanStart(shot: VideoBatchShot): boolean {
  if (shot.status !== "motion_accepted") return false;
  if (failsDraft(shot)) return false;
  const reason = typeof shot.blockReason === "string" ? shot.blockReason.trim() : "";
  if (reason === "") return true;
  if (isReferenceStateReason(reason)) return false;
  if (isCoverageReason(reason)) return shot.coverageOverride === true;
  if (isEyelineReason(reason)) return shot.directionOverride === true;
  return false;
}

export function videoBatchEligible(shots: readonly VideoBatchShot[]): VideoBatchShot[] {
  return shots.filter(videoShotCanStart).slice().sort(byShotNumber);
}

export function planVideoBatch(shots: readonly VideoBatchShot[], running: number, cap: number): string[] {
  return videoBatchEligible(shots)
    .slice(0, videoBatchSlots(running, cap))
    .map((shot) => shot.id);
}

export function videoBatchSeconds(shots: readonly VideoBatchShot[], running: number, cap: number): number {
  const ids = new Set(planVideoBatch(shots, running, cap));
  let durationMs = 0;
  for (const shot of videoBatchEligible(shots)) {
    if (!ids.has(shot.id) || !Number.isFinite(shot.durationMs)) continue;
    durationMs += shot.durationMs;
  }
  return durationMs / 1000;
}

export function cancelledVideoBatchIds(): readonly string[] {
  return [];
}

export function videoRefusalStops(message: string): boolean {
  return stopRefusals.some((refusal) => message.includes(refusal));
}

export async function runVideoBatch(
  ids: readonly string[],
  post: (id: string) => Promise<{ ok: true; jobId: string } | { ok: false; message: string }>,
): Promise<{ started: string[]; refusal: string | null }> {
  const started: string[] = [];
  for (const id of ids) {
    const result = await post(id);
    if (result.ok) {
      started.push(id);
      continue;
    }
    return { started, refusal: result.message };
  }
  return { started, refusal: null };
}

function failsDraft(shot: VideoBatchShot): boolean {
  if (shot.status === "draft") return true;
  if (shot.characterSheetApprovedAt === undefined && shot.sceneHasApprovedStill === undefined) return false;
  return shotIsDraft({
    sheetApprovedAt: shot.characterSheetApprovedAt ?? [],
    sceneHasApprovedStill: shot.sceneHasApprovedStill === true,
  });
}

function byShotNumber(left: VideoBatchShot, right: VideoBatchShot): number {
  if (left.number !== right.number) return left.number - right.number;
  if (left.id < right.id) return -1;
  if (left.id > right.id) return 1;
  return 0;
}
