import { grokVideoModel } from "../grok/client";
import { shotVideoPrompt, type ShotSpeechLine } from "../prompts/build";
import { approvedStillPicture, startFromApprovedStill } from "./motion";
import { videoReferenceIds, type VideoReference } from "./refs";
import { isReferenceStateReason } from "./scene-state";

export const fullShotFileName = "video.mp4";
export const fullShotConfirmCopy =
  "Generate the shot with Grok Imagine Video 1.5. xAI bills your Grok account.";
export const acceptMotionBeforeFullShotMessage = "Accept the motion test before the full shot.";

const fullShotStatuses = new Set(["motion_accepted", "picture_ready"]);

export type FullShotPayload = {
  modelId: string;
  durationMs: number;
  stillTakeId: string;
  frameIds: string[];
  prompt: string;
};

export const takeFailureReasons = ["Broken hand", "Merged body", "Wardrobe mismatch"] as const;

export type TakeFailureReason = (typeof takeFailureReasons)[number];

export type MainVideoTake = {
  id: string;
  main: boolean;
  failureReason: string | null;
};

export type FailTakeKind = "still" | "motion" | "video";

export type FailTakeRecord = {
  id: string;
  kind: FailTakeKind;
  approved: boolean;
  main: boolean;
  failureReason: string | null;
  storagePath: string;
};

export type FailTakeStatus =
  | "draft"
  | "blocked"
  | "ready"
  | "still_approved"
  | "motion_accepted"
  | "picture_ready";

export function isTakeFailureReason(value: string): value is TakeFailureReason {
  return (takeFailureReasons as readonly string[]).includes(value);
}

function withoutSoundCue(prompt: string, soundCue: string | null): string {
  const cue = soundCue?.trim() ?? "";
  if (cue === "") return prompt;
  return prompt
    .split("\n")
    .filter((line) => line.trim() !== cue)
    .join("\n");
}

export function fullShotPayload(input: {
  picturePrompt: string;
  soundCue: string | null;
  lines: readonly ShotSpeechLine[];
  stillTakeId: string;
  durationMs: number;
  refs: readonly VideoReference[];
}): FullShotPayload {
  const picture = withoutSoundCue(approvedStillPicture(input.picturePrompt), input.soundCue);
  const stillTakeId = input.stillTakeId.trim();
  const framed = [picture, startFromApprovedStill].filter((part) => part !== "").join("\n");
  const frameIds = videoReferenceIds(
    input.refs.filter((ref) => ref.kind === "first_frame" || ref.kind === "last_frame"),
  );
  return {
    modelId: grokVideoModel,
    durationMs: input.durationMs,
    stillTakeId,
    frameIds,
    prompt: shotVideoPrompt(framed, input.lines),
  };
}

export function shotCanGenerateFullShot(shot: {
  status?: string;
  blockReason?: string | null;
  coverageOverride?: boolean;
  stillTake?: { id: string; approved: boolean } | null;
  motionTake?: { approved: boolean; stillTakeId?: string | null } | null;
}): boolean {
  if (isReferenceStateReason(shot.blockReason) && shot.coverageOverride !== true) return false;
  if (!shot.status || !fullShotStatuses.has(shot.status)) return false;
  if (shot.stillTake?.approved !== true || shot.motionTake?.approved !== true) return false;
  if (shot.motionTake.stillTakeId == null) return true;
  return shot.motionTake.stillTakeId === shot.stillTake.id;
}

export async function queueFullShot(
  shot: {
    status?: string;
    stillTake?: { id: string; approved: boolean } | null;
    motionTake?: { approved: boolean; stillTakeId?: string | null } | null;
  },
  deps: { insert?: (row: { stage: "video"; creditCharge: number }) => Promise<void> } = {},
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!shotCanGenerateFullShot(shot)) {
    return { ok: false, message: acceptMotionBeforeFullShotMessage };
  }
  if (deps.insert) await deps.insert({ stage: "video", creditCharge: 0 });
  return { ok: true };
}

export function failTake(
  takes: readonly FailTakeRecord[],
  takeId: string,
  reason: string,
  status: FailTakeStatus,
): { ok: true; status: FailTakeStatus; takes: FailTakeRecord[] } | { ok: false } {
  if (!isTakeFailureReason(reason)) return { ok: false };
  const chosen = takes.find((take) => take.id === takeId);
  if (!chosen || chosen.kind !== "video") return { ok: false };
  const next = takes.map((take) =>
    take.id === takeId ? { ...take, failureReason: reason, main: false } : { ...take },
  );
  if (next.some((take) => take.kind === "video" && take.main)) {
    return { ok: true, status, takes: next };
  }
  const motionAccepted = next.some((take) => take.kind === "motion" && take.approved);
  if (motionAccepted) {
    if (status === "picture_ready" || status === "motion_accepted") {
      return { ok: true, status: "motion_accepted", takes: next };
    }
    return { ok: true, status, takes: next };
  }
  if (
    next.some((take) => take.kind === "still" && take.approved) &&
    (status === "picture_ready" || status === "motion_accepted" || status === "still_approved")
  ) {
    return { ok: true, status: "still_approved", takes: next };
  }
  return { ok: true, status, takes: next };
}

export function generateAgainFromFailedTake(shot: {
  status?: string;
  stillTake?: { id: string; approved: boolean } | null;
  motionTake?: { id?: string; approved: boolean; stillTakeId?: string | null } | null;
  videoTakes?: readonly { id?: string; main: boolean; failureReason: string | null }[];
}): boolean {
  const videos = shot.videoTakes ?? [];
  if (videos.some((take) => take.main)) return false;
  if (!videos.some((take) => take.failureReason !== null)) return false;
  return shotCanGenerateFullShot(shot);
}

export function makeVideoMain(
  takes: readonly MainVideoTake[],
  takeId: string,
): { ok: true; status: "picture_ready"; takes: MainVideoTake[] } | { ok: false } {
  const chosen = takes.find((take) => take.id === takeId);
  if (!chosen || chosen.failureReason !== null) return { ok: false };
  return {
    ok: true,
    status: "picture_ready",
    takes: takes.map((take) => ({ ...take, main: take.id === takeId })),
  };
}

export function videoStoragePath(parts: {
  organizationId: string;
  projectId: string;
  episodeId: string;
  jobId: string;
}): string {
  return `${parts.organizationId}/${parts.projectId}/${parts.episodeId}/${parts.jobId}/${fullShotFileName}`;
}
