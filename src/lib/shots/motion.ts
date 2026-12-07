import { shotVideoPrompt, type ShotSpeechLine } from "../prompts/build";
import { isReferenceStateReason } from "./scene-state";

export const motionTestSeconds = 4;
export const motionClipFileName = "motion.mp4";
export const motionTestConfirmCopy =
  "Motion test with Grok Imagine Video 1.5. xAI bills your Grok account.";
export const approveStillBeforeMotionMessage = "Approve the still before a motion test.";
export const startFromApprovedStill = "Start from the approved still.";

export type MotionTestPayload = {
  stillTakeId: string;
  sourceStillPath: string;
  prompt: string;
};

export type MotionDecision = {
  approved: boolean;
  status: string;
  stillApproved: true;
};

function withoutSoundCue(prompt: string, soundCue: string | null): string {
  const cue = soundCue?.trim() ?? "";
  if (cue === "") return prompt;
  return prompt
    .split("\n")
    .filter((line) => line.trim() !== cue)
    .join("\n");
}

function shortenOpening(prompt: string): string {
  const kept: string[] = [];
  for (const line of prompt.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    const match = /^(\d+)-(\d+)\s+(.+)$/.exec(trimmed);
    if (!match) {
      kept.push(trimmed);
      continue;
    }
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (start >= motionTestSeconds) continue;
    const nextEnd = Math.min(end, motionTestSeconds);
    if (nextEnd <= start) continue;
    kept.push(`${start}-${nextEnd} ${match[3]}`);
  }
  return kept.join("\n");
}

export function motionTestPrompt(input: {
  picturePrompt: string;
  soundCue: string | null;
  lines: readonly ShotSpeechLine[];
  stillTakeId: string;
  sourceStillPath: string;
}): MotionTestPayload {
  const opening = shortenOpening(withoutSoundCue(approvedStillPicture(input.picturePrompt), input.soundCue));
  const stillTakeId = input.stillTakeId.trim();
  const picture = [opening, startFromApprovedStill, stillTakeId].filter((part) => part !== "").join("\n");
  return {
    stillTakeId,
    sourceStillPath: input.sourceStillPath,
    prompt: shotVideoPrompt(picture, input.lines),
  };
}

export function approvedStillPicture(picturePrompt: string): string {
  return picturePrompt;
}

export function shotCanMotionTest(shot: {
  status?: string;
  stillTake?: { approved: boolean } | null;
  blockReason?: string | null;
  coverageOverride?: boolean;
}): boolean {
  if (isReferenceStateReason(shot.blockReason) && shot.coverageOverride !== true) return false;
  return shot.status === "still_approved" && shot.stillTake?.approved === true;
}

export function acceptMotion(): MotionDecision {
  return { approved: true, status: "motion_accepted", stillApproved: true };
}

export function rejectMotion(status: string): MotionDecision {
  if (status === "motion_accepted" || status === "still_approved") {
    return { approved: false, status: "still_approved", stillApproved: true };
  }
  return { approved: false, status, stillApproved: true };
}

export function motionStoragePath(parts: {
  organizationId: string;
  projectId: string;
  episodeId: string;
  jobId: string;
}): string {
  return `${parts.organizationId}/${parts.projectId}/${parts.episodeId}/${parts.jobId}/${motionClipFileName}`;
}
