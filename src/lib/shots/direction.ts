import { z } from "zod";
import { isCoverageReason } from "./coverage";

export const sceneStillMissingReason = "The scene still is not approved.";

const screenDirections = ["left", "right", "camera"] as const;
const cameraSides = ["a", "b"] as const;

export type ScreenDirection = (typeof screenDirections)[number];
export type CameraSide = (typeof cameraSides)[number];

export type DirectionPerformer = {
  assetId: string;
  name: string;
  screenDirection: ScreenDirection | null;
  lookTarget: string | null;
};

export type DirectionShot = {
  id: string;
  number: number;
  description: string;
  cameraSide: CameraSide | null;
  status: string;
  blockReason: string | null;
  sceneStillApproved: boolean;
  performers: readonly DirectionPerformer[];
};

export type PerformerWrite = {
  assetId: string;
  screenDirection: ScreenDirection | null;
  lookTarget: string | null;
};

export type DirectionProposal = {
  shotId: string;
  blocked: boolean;
  reason: string | null;
  cameraSide: CameraSide | null;
  performers: PerformerWrite[];
};

const laterStatuses = new Set(["still_approved", "motion_accepted", "picture_ready"]);

const directionPerformerBody = z.strictObject({
  assetId: z.uuid(),
  screenDirection: z.enum(screenDirections),
  lookTarget: z.string().trim().min(1),
});

export const shotDirectionBody = z.strictObject({
  cameraSide: z.enum(cameraSides),
  performers: z.array(directionPerformerBody),
  soundCue: z.string(),
});

export type ShotDirectionBody = z.infer<typeof shotDirectionBody>;

export function parseShotDirectionBody(
  body: unknown,
): { ok: true; body: ShotDirectionBody } | { ok: false } {
  const parsed = shotDirectionBody.safeParse(body);
  if (!parsed.success) return { ok: false };
  return { ok: true, body: parsed.data };
}

function isScreenDirection(value: string | null): value is ScreenDirection {
  return value === "left" || value === "right" || value === "camera";
}

function isCameraSide(value: string | null): value is CameraSide {
  return value === "a" || value === "b";
}

function byName(left: DirectionPerformer, right: DirectionPerformer): number {
  if (left.name < right.name) return -1;
  if (left.name > right.name) return 1;
  if (left.assetId < right.assetId) return -1;
  if (left.assetId > right.assetId) return 1;
  return 0;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function boundName(name: string): string {
  return `(?<![A-Za-z0-9])${escapeRegExp(name)}(?![A-Za-z0-9])`;
}

function mentions(description: string, pattern: RegExp): boolean {
  return pattern.test(description);
}

type ParsedLook = {
  screenDirection: ScreenDirection | null;
  lookTarget: string | null;
};

function subjectGap(subject: string): string {
  if (subject === "") return "(?<![A-Za-z0-9])";
  return `${subject}\\s+`;
}

function lookAtName(description: string, subject: string, others: readonly DirectionPerformer[]): string | null {
  const ordered = [...others].sort((left, right) => right.name.length - left.name.length || byName(left, right));
  const gap = subjectGap(subject);
  for (const other of ordered) {
    const name = other.name.trim();
    if (name === "") continue;
    const pattern = new RegExp(`${gap}looks\\s+(?:left\\s+|right\\s+)?at\\s+${boundName(name)}`, "i");
    if (mentions(description, pattern)) return other.name;
  }
  return null;
}

function parseSubject(description: string, subject: string, others: readonly DirectionPerformer[]): ParsedLook {
  const gap = subjectGap(subject);
  if (mentions(description, new RegExp(`${gap}looks\\s+at\\s+the\\s+camera\\b`, "i"))) {
    return { screenDirection: "camera", lookTarget: "camera" };
  }
  const atName = lookAtName(description, subject, others);
  if (mentions(description, new RegExp(`${gap}looks\\s+left\\b`, "i"))) {
    return { screenDirection: "left", lookTarget: atName };
  }
  if (mentions(description, new RegExp(`${gap}looks\\s+right\\b`, "i"))) {
    return { screenDirection: "right", lookTarget: atName };
  }
  if (atName) return { screenDirection: null, lookTarget: atName };
  return { screenDirection: null, lookTarget: null };
}

function parsePerformer(
  description: string,
  performer: DirectionPerformer,
  others: readonly DirectionPerformer[],
  onlyOne: boolean,
): ParsedLook {
  const name = performer.name.trim();
  if (name !== "") {
    const named = parseSubject(description, boundName(name), others);
    if (named.screenDirection || named.lookTarget) return named;
  }
  if (!onlyOne) return { screenDirection: null, lookTarget: null };
  return parseSubject(description, "", others);
}

function pairKey(performers: readonly DirectionPerformer[]): string {
  return performers
    .map((performer) => performer.assetId)
    .sort()
    .join("\0");
}

function blankPerformers(performers: readonly DirectionPerformer[]): PerformerWrite[] {
  return performers.map((performer) => ({
    assetId: performer.assetId,
    screenDirection: null,
    lookTarget: null,
  }));
}

export function proposeDirection(shots: readonly DirectionShot[]): DirectionProposal[] {
  const ordered = [...shots].sort((left, right) => left.number - right.number || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  const resolved = new Map<
    number,
    { pair: string; side: CameraSide | null; noLookWords: boolean }
  >();
  const proposals = new Map<string, DirectionProposal>();

  for (const shot of ordered) {
    const performers = [...shot.performers].sort(byName);
    if (!shot.sceneStillApproved) {
      proposals.set(shot.id, {
        shotId: shot.id,
        blocked: !laterStatuses.has(shot.status),
        reason: sceneStillMissingReason,
        cameraSide: null,
        performers: blankPerformers(performers),
      });
      resolved.set(shot.number, { pair: pairKey(performers), side: shot.cameraSide, noLookWords: false });
      continue;
    }

    const othersOf = (performer: DirectionPerformer) => performers.filter((item) => item.assetId !== performer.assetId);
    const parsed = performers.map((performer) =>
      parsePerformer(shot.description, performer, othersOf(performer), performers.length === 1),
    );
    const noLookWords = parsed.every((item) => item.screenDirection === null && item.lookTarget === null);
    let side: CameraSide = "a";
    const assigned: ParsedLook[] = parsed.map((item) => ({ ...item }));

    if (noLookWords && performers.length === 2) {
      const previous = resolved.get(shot.number - 1);
      const pair = pairKey(performers);
      const reverse = previous !== undefined && previous.noLookWords && previous.pair === pair && previous.side === "a";
      side = reverse ? "b" : "a";
      const first = performers[0];
      const second = performers[1];
      if (!first || !second) {
        assigned[0] = { screenDirection: null, lookTarget: null };
      } else if (side === "b") {
        assigned[0] = { screenDirection: "right", lookTarget: second.name };
        assigned[1] = { screenDirection: "left", lookTarget: first.name };
      } else {
        assigned[0] = { screenDirection: "left", lookTarget: second.name };
        assigned[1] = { screenDirection: "right", lookTarget: first.name };
      }
    }

    proposals.set(shot.id, {
      shotId: shot.id,
      blocked: false,
      reason: null,
      cameraSide: shot.cameraSide === null ? side : null,
      performers: performers.map((performer, index) => ({
        assetId: performer.assetId,
        screenDirection:
          performer.screenDirection === null ? (assigned[index]?.screenDirection ?? null) : null,
        lookTarget:
          performer.lookTarget === null || performer.lookTarget.trim() === ""
            ? (assigned[index]?.lookTarget ?? null)
            : null,
      })),
    });
    resolved.set(shot.number, {
      pair: pairKey(performers),
      side: shot.cameraSide ?? side,
      noLookWords: noLookWords && performers.length === 2,
    });
  }

  return shots.map((shot) => {
    const proposal = proposals.get(shot.id);
    if (!proposal) {
      return {
        shotId: shot.id,
        blocked: false,
        reason: null,
        cameraSide: null,
        performers: blankPerformers(shot.performers),
      };
    }
    return proposal;
  });
}

export function proposalNeedsWrite(
  shot: Pick<DirectionShot, "status" | "blockReason">,
  proposal: DirectionProposal,
): boolean {
  if (proposal.blocked) {
    return shot.status !== "blocked" || shot.blockReason !== sceneStillMissingReason;
  }
  if (shot.status === "blocked" && shot.blockReason === sceneStillMissingReason) return true;
  if (proposal.cameraSide !== null) return true;
  return proposal.performers.some(
    (performer) => performer.screenDirection !== null || performer.lookTarget !== null,
  );
}

export function isCameraSideValue(value: string | null): value is CameraSide {
  return isCameraSide(value);
}

export function isScreenDirectionValue(value: string | null): value is ScreenDirection {
  return isScreenDirection(value);
}

export const sameWayReason = "Both faces look the same way.";
export const splitReverseReason = "Split the reverse into its own segment.";

const protectedStatuses = new Set(["still_approved", "motion_accepted", "picture_ready"]);

export type EyelineBlock = {
  shotId: string;
  blocked: boolean;
  reason: string | null;
};

export type EyelineInput = DirectionShot & {
  directionOverride: boolean;
  draft: boolean;
};

export type EyelineWrite = {
  shotId: string;
  status: "draft" | "blocked" | "ready";
  blockReason: string | null;
  directionOverride: boolean;
};

function embeddedReverse(description: string): boolean {
  return description.includes("Cut: reverse") || description.includes("Cut: close-up");
}

function pairIds(shot: Pick<DirectionShot, "performers">): string | null {
  const ids = [...new Set(shot.performers.map((performer) => performer.assetId))].sort();
  if (ids.length !== 2 || !ids[0] || !ids[1]) return null;
  return `${ids[0]}\0${ids[1]}`;
}

function sameFacing(left: DirectionShot, right: DirectionShot): boolean {
  const faces = [...left.performers, ...right.performers];
  const direction = faces[0]?.screenDirection;
  if (direction !== "left" && direction !== "right") return false;
  return faces.every((face) => face.screenDirection === direction);
}

function thirdLook(left: DirectionShot, right: DirectionShot): boolean {
  const names = new Set<string>();
  for (const face of [...left.performers, ...right.performers]) {
    const name = face.name.trim().toLowerCase();
    if (name !== "") names.add(name);
    names.add(face.assetId.trim().toLowerCase());
  }
  for (const face of [...left.performers, ...right.performers]) {
    const target = (face.lookTarget ?? "").trim().toLowerCase();
    if (target === "" || target === "camera") continue;
    if (!names.has(target)) return true;
  }
  return false;
}

export function eyelineBlock(shots: readonly DirectionShot[]): EyelineBlock[] {
  const reasons = new Map<string, string>();
  for (const shot of shots) {
    if (embeddedReverse(shot.description)) reasons.set(shot.id, splitReverseReason);
  }
  const byNumber = new Map<number, DirectionShot[]>();
  for (const shot of shots) {
    const list = byNumber.get(shot.number) ?? [];
    list.push(shot);
    byNumber.set(shot.number, list);
  }
  for (const shot of shots) {
    const key = pairIds(shot);
    if (key === null) continue;
    for (const neighbor of byNumber.get(shot.number + 1) ?? []) {
      if (pairIds(neighbor) !== key) continue;
      if (thirdLook(shot, neighbor)) continue;
      if (!sameFacing(shot, neighbor)) continue;
      if (!reasons.has(shot.id)) reasons.set(shot.id, sameWayReason);
      if (!reasons.has(neighbor.id)) reasons.set(neighbor.id, sameWayReason);
    }
  }
  return shots.map((shot) => {
    const reason = reasons.get(shot.id) ?? null;
    return { shotId: shot.id, blocked: reason !== null, reason };
  });
}

function nextEyeline(
  shot: EyelineInput,
  reason: string | null,
): Omit<EyelineWrite, "shotId"> | null {
  if (isCoverageReason(shot.blockReason)) return null;
  if (reason) {
    if (shot.draft) {
      return { status: "draft", blockReason: null, directionOverride: shot.directionOverride };
    }
    return { status: "blocked", blockReason: reason, directionOverride: shot.directionOverride };
  }
  const clearingBlocked = shot.status === "blocked" && shot.blockReason !== sceneStillMissingReason;
  const clearingReason = shot.blockReason !== null && shot.blockReason !== sceneStillMissingReason;
  if (!clearingBlocked && !shot.directionOverride && !clearingReason) return null;
  const status = shot.draft || clearingBlocked || shot.status !== "ready" ? "draft" : "ready";
  return { status, blockReason: null, directionOverride: false };
}

export function eyelineWrites(shots: readonly EyelineInput[]): EyelineWrite[] {
  const blocks = new Map(eyelineBlock(shots).map((block) => [block.shotId, block.reason]));
  const writes: EyelineWrite[] = [];
  for (const shot of shots) {
    if (protectedStatuses.has(shot.status)) continue;
    if (!shot.sceneStillApproved || shot.blockReason === sceneStillMissingReason) continue;
    const next = nextEyeline(shot, blocks.get(shot.id) ?? null);
    if (!next) continue;
    if (
      next.status === shot.status &&
      next.blockReason === shot.blockReason &&
      next.directionOverride === shot.directionOverride
    ) {
      continue;
    }
    writes.push({ shotId: shot.id, ...next });
  }
  return writes;
}

export function assertShotReady(input: {
  status?: string;
  blockReason?: string | null;
  directionOverride?: boolean;
}): { ok: true } | { ok: false; message: string } {
  if (input.status === "blocked" && input.directionOverride !== true) {
    const message =
      typeof input.blockReason === "string" && input.blockReason.trim() !== ""
        ? input.blockReason
        : sameWayReason;
    return { ok: false, message };
  }
  return { ok: true };
}

export function applyDirectionOverride<T extends { screenDirection: ScreenDirection | null }>(
  performers: readonly T[],
): { directionOverride: true; performers: T[] } {
  return {
    directionOverride: true,
    performers: performers.map((performer) => ({ ...performer })),
  };
}

export function isEyelineReason(reason: string | null | undefined): boolean {
  return reason === sameWayReason || reason === splitReverseReason;
}
