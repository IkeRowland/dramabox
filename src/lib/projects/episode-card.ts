import { z } from "zod";
import type { Episode } from "../domain/episode";

export const episodeResolutions = ["480p", "720p"] as const;

export type EpisodeResolution = (typeof episodeResolutions)[number];

export type EpisodeCardStatus = "not-started" | "in-progress" | "completed";

export const setEpisodeResolutionSchema = z.strictObject({
  episodeId: z.uuid(),
  resolution: z.enum(episodeResolutions),
});

export function episodeCardStatus(status: Episode["status"]): EpisodeCardStatus {
  if (status === "locked") return "in-progress";
  if (status === "done") return "completed";
  return "not-started";
}

export function scriptLine(script: string): "Script ready" | "No script yet" {
  return script.trim() === "" ? "No script yet" : "Script ready";
}

export function mergeLine(merged: boolean): "Film merged" | "Not merged" {
  return merged ? "Film merged" : "Not merged";
}

export function durationLine(duration: string | null | undefined): string {
  if (typeof duration !== "string") return "—";
  const trimmed = duration.trim();
  return trimmed === "" ? "—" : trimmed;
}

export function readTargetSeconds(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (parsed > 0) return parsed;
  }
  return null;
}

export function durationFromTargetSeconds(seconds: number | null | undefined): string | null {
  const stored = readTargetSeconds(seconds);
  if (stored === null) return null;
  return `${stored}s`;
}

export function resolutionLabel(resolution: string): string {
  const trimmed = resolution.trim();
  return trimmed === "" ? "720p" : trimmed;
}

export function isEpisodeResolution(value: string): value is EpisodeResolution {
  return (episodeResolutions as readonly string[]).includes(value);
}

export function positionLabel(position: number): string {
  if (!Number.isFinite(position) || position < 0) return "00";
  return String(Math.trunc(position)).padStart(2, "0");
}

export function nextEpisodePosition(positions: readonly number[]): number {
  const highest = positions.reduce((max, position) => Math.max(max, position), 0);
  return highest + 1;
}

export function addEpisodeLabel(nextPosition: number): string {
  return `Add episode ${nextPosition}`;
}

export function mergeExists(
  jobs: readonly { stage: string; status: string }[] | null | undefined,
): boolean {
  return (jobs ?? []).some((job) => job.stage === "merge" && job.status === "succeeded");
}
