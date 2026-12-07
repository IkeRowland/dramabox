import { coverageBlock, isCoverageReason, type CoverageSegment } from "../shots/coverage";
import { assertShotReady } from "../shots/direction";
import { isReferenceStateReason } from "../shots/scene-state";
import { clipMayStart, stillNotApprovedMessage } from "../shots/still";
import { assertGenerationAllowed } from "./generation-allowed";

export const lipsyncRefusal = "Grok has no lip-sync model.";
export const draftShotRefusal = "The shot is still a draft.";

const draftStages = new Set(["motion", "video"]);
const pictureStages = new Set(["still", "motion", "video"]);

export type EnqueueInput = {
  organizationId: string;
  stage: string;
  shotId?: string | null;
  lineId?: string | null;
  creditCharge?: number;
  draft?: boolean;
  status?: string;
  blockReason?: string | null;
  directionOverride?: boolean;
  coverageOverride?: boolean;
  coverageShots?: readonly CoverageSegment[];
};

export type EnqueueDependencies = {
  insert?: (row: EnqueueInput) => Promise<void>;
  assertAllowed?: typeof assertGenerationAllowed;
};

export async function enqueue(
  input: EnqueueInput,
  deps: EnqueueDependencies = {},
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (input.stage === "lipsync") return { ok: false, message: lipsyncRefusal };
  if (
    pictureStages.has(input.stage) &&
    isReferenceStateReason(input.blockReason) &&
    input.coverageOverride !== true
  ) {
    return { ok: false, message: input.blockReason?.trim() ?? "" };
  }
  if (draftStages.has(input.stage) && input.draft === true) {
    return { ok: false, message: draftShotRefusal };
  }
  if (draftStages.has(input.stage)) {
    const coverageReason =
      input.coverageShots && input.shotId
        ? (coverageBlock(input.coverageShots).find((item) => item.shotId === input.shotId)?.reason ?? null)
        : null;
    if (coverageReason && input.coverageOverride !== true) {
      return { ok: false, message: coverageReason };
    }
    const coverageCleared =
      input.coverageOverride === true && (coverageReason !== null || isCoverageReason(input.blockReason));
    const ready = assertShotReady({
      status: input.status,
      blockReason: input.blockReason,
      directionOverride: input.directionOverride === true || coverageCleared,
    });
    if (!ready.ok) return ready;
    if (!clipMayStart(input.status)) return { ok: false, message: stillNotApprovedMessage };
  }
  if (input.stage === "voice") {
    const allowed = await (deps.assertAllowed ?? assertGenerationAllowed)(input.organizationId);
    if (!allowed.ok) return allowed;
  }
  if (deps.insert) {
    await deps.insert({
      organizationId: input.organizationId,
      stage: input.stage,
      shotId: input.shotId,
      lineId: input.lineId,
      creditCharge: input.creditCharge ?? 0,
    });
  }
  return { ok: true };
}
