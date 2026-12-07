import { z } from "zod";
import { episodeReadyToFinish, mergeSpeechBlock, type DoneShot } from "../shots/done";

export const markDoneBody = z.strictObject({
  done: z.boolean(),
});

export type EpisodeWorkStatus = "draft" | "locked" | "done";

export type MarkDoneResult =
  | { changed: true; status: EpisodeWorkStatus }
  | { changed: false; status: EpisodeWorkStatus; message: string };

function lockTimestamp(value: string | null): boolean {
  return typeof value === "string" && value.trim() !== "";
}

export function resolveMarkDone(input: {
  done: boolean;
  currentStatus: EpisodeWorkStatus;
  scriptLockedAt: string | null;
  shots: readonly DoneShot[];
}): MarkDoneResult {
  if (input.done) {
    if (!episodeReadyToFinish(input.shots)) {
      return {
        changed: false,
        status: input.currentStatus,
        message: mergeSpeechBlock(input.shots) ?? "Shot 00 has no clip.",
      };
    }
    return { changed: true, status: "done" };
  }
  return { changed: true, status: lockTimestamp(input.scriptLockedAt) ? "locked" : "draft" };
}
