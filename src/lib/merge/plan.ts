import { mergeSpeechBlock, type DoneShot } from "../shots/done";

export const mergeValidationMessage = "Check the text and try again.";

export type MergeCandidate = {
  id: string;
  number: number;
  status: string;
  storagePath: string | null;
  videoJobStatus: string | null;
};

const storedMergeShotsKind = "merge-shots";

export function storedMergeShotIds(shotIds: readonly string[]): string {
  return JSON.stringify({ kind: storedMergeShotsKind, shotIds: [...shotIds] });
}

export function readStoredMergeShotIds(value: unknown): string[] {
  if (typeof value !== "string" || value.trim() === "") return [];
  try {
    const parsed = JSON.parse(value) as { kind?: unknown; shotIds?: unknown };
    if (!parsed || parsed.kind !== storedMergeShotsKind || !Array.isArray(parsed.shotIds)) return [];
    return parsed.shotIds.filter((id): id is string => typeof id === "string" && id.trim() !== "");
  } catch {
    return [];
  }
}

export function plannedSourcePaths(
  shots: readonly MergeCandidate[],
  shotIds: readonly string[],
): string[] {
  const byId = new Map(shots.map((shot) => [shot.id, typeof shot.storagePath === "string" ? shot.storagePath.trim() : ""]));
  return shotIds.map((id) => byId.get(id) ?? "");
}

export function shotHasFile(shot: MergeCandidate): boolean {
  return typeof shot.storagePath === "string" && shot.storagePath.trim() !== "";
}

export function shotEligible(shot: MergeCandidate): boolean {
  return shot.status !== "blocked" && shotHasFile(shot);
}

export function filmStoragePaths(input: {
  organizationId: string;
  projectId: string;
  episodeId: string;
  jobId: string;
}): { film: string; poster: string } {
  const folder = `${input.organizationId}/${input.projectId}/${input.episodeId}/films/${input.jobId}`;
  return {
    film: `${folder}/film.mp4`,
    poster: `${folder}/poster.jpg`,
  };
}

export function captionsObjectPath(filmPath: string): string {
  const slash = filmPath.lastIndexOf("/");
  if (slash < 0) return "captions.vtt";
  return `${filmPath.slice(0, slash + 1)}captions.vtt`;
}

export function planMerge(
  shots: readonly MergeCandidate[],
  selectedIds: readonly string[],
): { ok: true; shotIds: string[] } | { ok: false; status: 400 | 409; message: string } {
  if (selectedIds.length === 0) {
    return { ok: false, status: 400, message: mergeValidationMessage };
  }

  const byId = new Map(shots.map((shot) => [shot.id, shot]));
  const chosen: MergeCandidate[] = [];
  for (const id of selectedIds) {
    const shot = byId.get(id);
    if (!shot) return { ok: false, status: 400, message: mergeValidationMessage };
    chosen.push(shot);
  }

  chosen.sort((left, right) => {
    if (left.number !== right.number) return left.number - right.number;
    if (left.id < right.id) return -1;
    if (left.id > right.id) return 1;
    return 0;
  });
  const ordered: MergeCandidate[] = [];
  const seen = new Set<string>();
  for (const shot of chosen) {
    if (seen.has(shot.id)) continue;
    seen.add(shot.id);
    ordered.push(shot);
  }

  for (const shot of ordered) {
    if (shotEligible(shot)) continue;
    const code = String(Number.isFinite(shot.number) && shot.number > 0 ? Math.trunc(shot.number) : 0).padStart(2, "0");
    if (!shotHasFile(shot) && shot.videoJobStatus === "recoverable") {
      return { ok: false, status: 409, message: `Shot ${code} can be recovered.` };
    }
    if (!shotHasFile(shot)) {
      return { ok: false, status: 409, message: `Shot ${code} has no file.` };
    }
    return { ok: false, status: 409, message: mergeValidationMessage };
  }

  return { ok: true, shotIds: ordered.map((shot) => shot.id) };
}

export function selectedSpeechShots(
  shotIds: readonly string[],
  speechShots: readonly DoneShot[],
): DoneShot[] {
  const byId = new Map(speechShots.map((shot) => [shot.id, shot]));
  const selected: DoneShot[] = [];
  for (const id of shotIds) {
    const shot = byId.get(id);
    if (shot) selected.push(shot);
  }
  return selected;
}

export function startMerge(input: {
  shots: readonly MergeCandidate[];
  selectedIds: readonly string[];
  speechShots?: readonly DoneShot[];
  insert: (shotIds: readonly string[]) => void;
}): { ok: true; shotIds: string[] } | { ok: false; status: 400 | 409; message: string } {
  const plan = planMerge(input.shots, input.selectedIds);
  if (!plan.ok) return plan;
  if (input.speechShots) {
    const block = mergeSpeechBlock(selectedSpeechShots(plan.shotIds, input.speechShots));
    if (block !== null) return { ok: false, status: 409, message: block };
  }
  input.insert(plan.shotIds);
  return plan;
}

export function acceptMergeResponse(input: {
  jobId: string;
  run: () => Promise<unknown>;
}): { status: 202; body: { jobId: string } } {
  try {
    const pending = input.run();
    void Promise.resolve(pending).catch(() => undefined);
  } catch {
    return { status: 202, body: { jobId: input.jobId } };
  }
  return { status: 202, body: { jobId: input.jobId } };
}
