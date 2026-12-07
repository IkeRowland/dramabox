import { sheetReferenceIds, type SheetFile } from "../assets/sheet";
import { buildShotPrompt } from "../prompts/build";
import { isCoverageReason, shotIsDraft } from "./coverage";
import { assertShotReady, isEyelineReason } from "./direction";
import { appendFactLines, isReferenceStateReason } from "./scene-state";

export const sheetRequiredMessage = "Every bound character needs an approved sheet.";
export const draftShotStillMessage = "The shot is still a draft.";
export const stillNotApprovedMessage = "The still is not approved.";
export const stillConfirmCopy =
  "Generate the still with Grok Imagine Image 2.0. xAI bills your Grok account.";
export const shotStillFileName = "still.png";

const clipReady = new Set(["still_approved", "motion_accepted", "picture_ready"]);
const laterThanStill = new Set(["motion_accepted", "picture_ready"]);

export type ShotStillCharacter = {
  name: string;
  screenDirection: "left" | "right" | "camera" | null;
  lookTarget: string | null;
  files: readonly SheetFile[];
  blocked?: boolean;
};

export type ShotStillPerformer = {
  name: string;
  screenDirection: "left" | "right" | "camera" | null;
  lookTarget: string | null;
};

export type ShotStillPayload = {
  fileIds: string[];
  cameraSide: "a" | "b";
  performers: ShotStillPerformer[];
  aspectRatio: "16:9" | "9:16";
  prompt: string;
};

function withoutSoundCue(prompt: string, soundCue: string | null): string {
  const cue = soundCue?.trim() ?? "";
  if (cue === "") return prompt;
  return prompt
    .split("\n")
    .filter((line) => line.trim() !== cue)
    .join("\n");
}

export function shotStillPayload(input: {
  description: string;
  durationMs: number;
  scene: string;
  props: readonly string[];
  soundCue: string | null;
  cameraSide: "a" | "b";
  characters: readonly ShotStillCharacter[];
  aspectRatio: "16:9" | "9:16";
  factLines?: readonly string[];
  blockedFileIds?: readonly string[];
}): ShotStillPayload {
  const picture = buildShotPrompt(
    input.description,
    input.durationMs,
    input.characters.map((character) => character.name),
    input.scene,
    input.props,
  );
  const aspectLine = `Aspect ratio: ${input.aspectRatio}`;
  const prompt = appendFactLines(
    withoutSoundCue(picture === "" ? "" : `${picture}\n${aspectLine}`, input.soundCue),
    input.factLines ?? [],
  );
  const blockedIds = new Set(
    (input.blockedFileIds ?? []).map((fileId) => fileId.trim()).filter((fileId) => fileId !== ""),
  );
  const fileIds: string[] = [];
  for (const character of input.characters) {
    if (character.blocked) continue;
    for (const fileId of sheetReferenceIds(character.files)) {
      if (blockedIds.has(fileId) || fileIds.includes(fileId)) continue;
      fileIds.push(fileId);
    }
  }
  return {
    fileIds,
    cameraSide: input.cameraSide,
    performers: input.characters.map((character) => ({
      name: character.name,
      screenDirection: character.screenDirection,
      lookTarget: character.lookTarget,
    })),
    aspectRatio: input.aspectRatio,
    prompt,
  };
}

export function stillGate(input: {
  status: string;
  blockReason: string | null;
  directionOverride: boolean;
  coverageOverride: boolean;
  sheetApprovedAt: readonly (string | null)[];
  sceneHasApprovedStill: boolean;
}): { ok: true } | { ok: false; message: string } {
  const missingSheet = input.sheetApprovedAt.some((value) => value === null || value.trim() === "");
  if (missingSheet) return { ok: false, message: sheetRequiredMessage };
  if (
    shotIsDraft({
      sheetApprovedAt: input.sheetApprovedAt,
      sceneHasApprovedStill: input.sceneHasApprovedStill,
    })
  ) {
    return { ok: false, message: draftShotStillMessage };
  }
  if (input.status === "blocked") {
    const coverage = isCoverageReason(input.blockReason);
    const eyeline = isEyelineReason(input.blockReason);
    const cleared = coverage ? input.coverageOverride : eyeline ? input.directionOverride : false;
    if (!cleared) {
      return assertShotReady({
        status: input.status,
        blockReason: input.blockReason,
        directionOverride: false,
      });
    }
  }
  return { ok: true };
}

export function shotCanGenerateStill(shot: {
  status?: string;
  blockReason?: string | null;
  directionOverride?: boolean;
  coverageOverride?: boolean;
  characterSheetApprovedAt?: readonly (string | null)[];
  sceneHasApprovedStill?: boolean;
}): boolean {
  if (isReferenceStateReason(shot.blockReason) && shot.coverageOverride !== true) return false;
  if (!shot.status) return false;
  const gate = stillGate({
    status: shot.status,
    blockReason: shot.blockReason ?? null,
    directionOverride: shot.directionOverride === true,
    coverageOverride: shot.coverageOverride === true,
    sheetApprovedAt: shot.characterSheetApprovedAt ?? [null],
    sceneHasApprovedStill: shot.sceneHasApprovedStill === true,
  });
  return gate.ok;
}

export function approveStill(status: string): { approved: true; status: string } {
  if (laterThanStill.has(status)) return { approved: true, status };
  return { approved: true, status: "still_approved" };
}

export function rejectStill(status: string): { approved: false; status: string } {
  if (status === "still_approved") return { approved: false, status: "ready" };
  return { approved: false, status };
}

export function clipMayStart(status: string | undefined): boolean {
  return status !== undefined && clipReady.has(status);
}

export function shotStillStoragePath(parts: {
  organizationId: string;
  projectId: string;
  episodeId: string;
  jobId: string;
}): string {
  return `${parts.organizationId}/${parts.projectId}/${parts.episodeId}/${parts.jobId}/${shotStillFileName}`;
}
