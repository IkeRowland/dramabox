import type { LineDelivery } from "../domain/shot";
import type { DoneLine, DoneShot } from "../shots/done";
import { createAdminClient } from "../supabase/admin";
import { createClient } from "../supabase/server";
import { oneDescriptionLine } from "./surface";
import { readStoredMergeShotIds, shotEligible, type MergeCandidate } from "./plan";

export type MergeCard = {
  id: string;
  number: number;
  description: string;
  durationMs: number;
  eligible: boolean;
  thumbUrl: string | null;
};

export type MergeFilm = {
  id: string;
  posterUrl: string | null;
  durationMs: number;
  succeeded: boolean;
  playable: boolean;
  failureReason: string | null;
  shotIds: string[];
};

export type MergeBeds = {
  musicPath: string | null;
  effectsPath: string | null;
  roomPath: string | null;
};

export type MergeTitleCard = {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  placement: "top" | "middle" | "bottom";
};

export type MergeCaptionCard = {
  lineId: string;
  shotNumber: number;
  delivery: LineDelivery;
  text: string;
  placement: "top" | "middle" | "bottom";
};

export type MergeBoard = {
  readable: boolean;
  cards: MergeCard[];
  films: MergeFilm[];
  doneShots: DoneShot[];
  candidates: MergeCandidate[];
  beds: MergeBeds;
  titles: MergeTitleCard[];
  captions: MergeCaptionCard[];
};

const emptyBeds: MergeBeds = {
  musicPath: null,
  effectsPath: null,
  roomPath: null,
};

const emptyBoard: MergeBoard = {
  readable: false,
  cards: [],
  films: [],
  doneShots: [],
  candidates: [],
  beds: emptyBeds,
  titles: [],
  captions: [],
};

function readNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function readText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function readPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function isDelivery(value: string): value is LineDelivery {
  return value === "on_camera" || value === "vo" || value === "os" || value === "phone";
}

function readPlacement(value: unknown): "top" | "middle" | "bottom" {
  if (value === "top" || value === "middle" || value === "bottom") return value;
  return "bottom";
}

async function signedUrls(paths: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.map((path) => path.trim()).filter((path) => path !== ""))];
  const urls = new Map<string, string>();
  if (unique.length === 0) return urls;
  const admin = createAdminClient();
  const signed = await admin.storage.from("productions").createSignedUrls(unique, 60 * 60);
  for (const item of signed.data ?? []) {
    if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
  }
  return urls;
}

export async function loadMergeBoard(episodeId: string, organizationId: string): Promise<MergeBoard> {
  try {
    const supabase = await createClient();
    const shotRows = await supabase
      .from("shots")
      .select("id, number, description, duration_ms, status")
      .eq("episode_id", episodeId)
      .eq("organization_id", organizationId)
      .order("number", { ascending: true });
    if (shotRows.error || !Array.isArray(shotRows.data)) return emptyBoard;

    const shots: Array<{ id: string; number: number; description: string; durationMs: number; status: string }> = [];
    for (const row of shotRows.data) {
      if (!row || typeof row !== "object") continue;
      const shot = row as {
        id?: unknown;
        number?: unknown;
        description?: unknown;
        duration_ms?: unknown;
        status?: unknown;
      };
      const number = readNumber(shot.number);
      if (typeof shot.id !== "string" || number === null || typeof shot.status !== "string") continue;
      shots.push({
        id: shot.id,
        number,
        description: readText(shot.description),
        durationMs: readNumber(shot.duration_ms) ?? 0,
        status: shot.status,
      });
    }

    const shotIds = shots.map((shot) => shot.id);
    const admin = createAdminClient();
    const takeRows =
      shotIds.length === 0
        ? { error: null, data: [] as unknown[] }
        : await admin
            .from("takes")
            .select("shot_id, kind, main, approved, failure_reason, storage_path")
            .eq("organization_id", organizationId)
            .in("shot_id", shotIds);
    if (takeRows.error || !Array.isArray(takeRows.data)) return { ...emptyBoard, readable: false };

    const videoPath = new Map<string, string>();
    const stillPath = new Map<string, string>();
    for (const row of takeRows.data) {
      if (!row || typeof row !== "object") continue;
      const take = row as {
        shot_id?: unknown;
        kind?: unknown;
        main?: unknown;
        approved?: unknown;
        failure_reason?: unknown;
        storage_path?: unknown;
      };
      if (typeof take.shot_id !== "string" || typeof take.storage_path !== "string") continue;
      const path = take.storage_path.trim();
      if (path === "") continue;
      if (take.kind === "video" && take.main === true && take.failure_reason == null) {
        videoPath.set(take.shot_id, path);
      }
      if (take.kind === "still" && take.approved === true) stillPath.set(take.shot_id, path);
    }

    const jobRows =
      shotIds.length === 0
        ? { error: null, data: [] as unknown[] }
        : await supabase
            .from("jobs")
            .select("shot_id, status, created_at")
            .eq("episode_id", episodeId)
            .eq("organization_id", organizationId)
            .eq("stage", "video")
            .order("created_at", { ascending: false });
    const recoverable = new Set<string>();
    const newestStatus = new Map<string, string>();
    if (!jobRows.error && Array.isArray(jobRows.data)) {
      for (const row of jobRows.data) {
        if (!row || typeof row !== "object") continue;
        const job = row as { shot_id?: unknown; status?: unknown };
        if (typeof job.shot_id !== "string" || typeof job.status !== "string") continue;
        if (!newestStatus.has(job.shot_id)) newestStatus.set(job.shot_id, job.status);
        if (job.status === "recoverable") recoverable.add(job.shot_id);
      }
    }

    const durationById = new Map(shots.map((shot) => [shot.id, shot.durationMs]));
    const candidates: MergeCandidate[] = shots.map((shot) => ({
      id: shot.id,
      number: shot.number,
      status: shot.status,
      storagePath: videoPath.get(shot.id) ?? null,
      videoJobStatus: recoverable.has(shot.id) ? "recoverable" : (newestStatus.get(shot.id) ?? null),
    }));

    const lineRows =
      shotIds.length === 0
        ? { error: null, data: [] as unknown[] }
        : await supabase
            .from("spoken_lines")
            .select("id, shot_id, delivery, stem_path, text")
            .eq("organization_id", organizationId)
            .in("shot_id", shotIds)
            .order("id", { ascending: true });
    const linesByShot = new Map<string, DoneLine[]>();
    if (!lineRows.error && Array.isArray(lineRows.data)) {
      for (const row of lineRows.data) {
        if (!row || typeof row !== "object") continue;
        const line = row as {
          id?: unknown;
          shot_id?: unknown;
          delivery?: unknown;
          stem_path?: unknown;
          text?: unknown;
        };
        if (typeof line.id !== "string" || typeof line.shot_id !== "string" || typeof line.delivery !== "string") {
          continue;
        }
        if (!isDelivery(line.delivery)) continue;
        const list = linesByShot.get(line.shot_id) ?? [];
        const stem = typeof line.stem_path === "string" && line.stem_path.trim() !== "" ? line.stem_path : null;
        list.push({ id: line.id, delivery: line.delivery, speechOutput: stem, text: readText(line.text) });
        linesByShot.set(line.shot_id, list);
      }
    }

    const mergeRows = await admin
      .from("merges")
      .select("id, job_id, shot_ids, storage_path, poster_path, created_at")
      .eq("episode_id", episodeId)
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false });
    const merges: Array<{
      id: string;
      jobId: string;
      shotIds: string[];
      storagePath: string;
      posterPath: string;
      createdAt: string;
    }> = [];
    if (!mergeRows.error && Array.isArray(mergeRows.data)) {
      for (const row of mergeRows.data) {
        if (!row || typeof row !== "object") continue;
        const film = row as {
          id?: unknown;
          job_id?: unknown;
          shot_ids?: unknown;
          storage_path?: unknown;
          poster_path?: unknown;
          created_at?: unknown;
        };
        if (typeof film.id !== "string" || typeof film.job_id !== "string") continue;
        if (typeof film.storage_path !== "string" || typeof film.poster_path !== "string") continue;
        const ids = Array.isArray(film.shot_ids)
          ? film.shot_ids.filter((id): id is string => typeof id === "string")
          : [];
        merges.push({
          id: film.id,
          jobId: film.job_id,
          shotIds: ids,
          storagePath: film.storage_path,
          posterPath: film.poster_path,
          createdAt: typeof film.created_at === "string" ? film.created_at : "",
        });
      }
    }

    const failedJobs: Array<{
      id: string;
      createdAt: string;
      failureReason: string | null;
      shotIds: string[];
    }> = [];
    const failedRows = await admin
      .from("jobs")
      .select("id, failure_reason, output_text, created_at")
      .eq("episode_id", episodeId)
      .eq("organization_id", organizationId)
      .eq("stage", "merge")
      .eq("status", "failed")
      .order("created_at", { ascending: false });
    if (!failedRows.error && Array.isArray(failedRows.data)) {
      for (const row of failedRows.data) {
        if (!row || typeof row !== "object") continue;
        const job = row as {
          id?: unknown;
          failure_reason?: unknown;
          output_text?: unknown;
          created_at?: unknown;
        };
        if (typeof job.id !== "string") continue;
        const reason = typeof job.failure_reason === "string" ? job.failure_reason.trim() : "";
        failedJobs.push({
          id: job.id,
          createdAt: typeof job.created_at === "string" ? job.created_at : "",
          failureReason: reason === "" ? null : reason,
          shotIds: readStoredMergeShotIds(job.output_text),
        });
      }
    }

    const jobIds = merges.map((film) => film.jobId);
    const succeeded = new Set<string>();
    if (jobIds.length > 0) {
      const statuses = await admin
        .from("jobs")
        .select("id, status")
        .eq("organization_id", organizationId)
        .in("id", jobIds);
      if (!statuses.error && Array.isArray(statuses.data)) {
        for (const row of statuses.data) {
          if (!row || typeof row !== "object") continue;
          const job = row as { id?: unknown; status?: unknown };
          if (typeof job.id === "string" && job.status === "succeeded") succeeded.add(job.id);
        }
      }
    }

    let urls = new Map<string, string>();
    try {
      urls = await signedUrls([...stillPath.values(), ...merges.map((film) => film.posterPath)]);
    } catch {
      urls = new Map();
    }

    const cards: MergeCard[] = candidates.map((shot) => {
      const source = shots.find((item) => item.id === shot.id);
      const thumbPath = stillPath.get(shot.id) ?? "";
      return {
        id: shot.id,
        number: shot.number,
        description: oneDescriptionLine(source?.description ?? ""),
        durationMs: source?.durationMs ?? 0,
        eligible: shotEligible(shot),
        thumbUrl: thumbPath === "" ? null : (urls.get(thumbPath) ?? null),
      };
    });

    const ranked = [
      ...merges
        .filter((film) => succeeded.has(film.jobId))
        .map((film) => ({
          id: film.id,
          createdAt: film.createdAt,
          posterUrl: urls.get(film.posterPath) ?? null,
          durationMs: film.shotIds.reduce((sum, id) => sum + (durationById.get(id) ?? 0), 0),
          succeeded: true,
          playable: film.storagePath.trim() !== "",
          failureReason: null as string | null,
          shotIds: film.shotIds,
        })),
      ...failedJobs.map((job) => ({
        id: job.id,
        createdAt: job.createdAt,
        posterUrl: null as string | null,
        durationMs: job.shotIds.reduce((sum, id) => sum + (durationById.get(id) ?? 0), 0),
        succeeded: false,
        playable: false,
        failureReason: job.failureReason,
        shotIds: job.shotIds,
      })),
    ].sort((left, right) => (left.createdAt < right.createdAt ? 1 : left.createdAt > right.createdAt ? -1 : 0));
    const films: MergeFilm[] = ranked.map((film) => ({
      id: film.id,
      posterUrl: film.posterUrl,
      durationMs: film.durationMs,
      succeeded: film.succeeded,
      playable: film.playable,
      failureReason: film.failureReason,
      shotIds: film.shotIds,
    }));

    const doneShots: DoneShot[] = shots.map((shot) => ({
      id: shot.id,
      number: shot.number,
      videoOutput: videoPath.has(shot.id) ? "ready" : null,
      lines: linesByShot.get(shot.id) ?? [],
    }));

    let beds = emptyBeds;
    try {
      const audio = await admin
        .from("episode_audio")
        .select("music_path, effects_path, room_path")
        .eq("episode_id", episodeId)
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (!audio.error && audio.data) {
        const row = audio.data as { music_path?: unknown; effects_path?: unknown; room_path?: unknown };
        beds = {
          musicPath: readPath(row.music_path),
          effectsPath: readPath(row.effects_path),
          roomPath: readPath(row.room_path),
        };
      }
    } catch {
      beds = emptyBeds;
    }

    const titleRows = await admin
      .from("merge_titles")
      .select("id, text, start_ms, end_ms, placement")
      .eq("episode_id", episodeId)
      .eq("organization_id", organizationId)
      .order("start_ms", { ascending: true });
    const titles: MergeTitleCard[] = [];
    if (!titleRows.error && Array.isArray(titleRows.data)) {
      for (const row of titleRows.data) {
        if (!row || typeof row !== "object") continue;
        const title = row as {
          id?: unknown;
          text?: unknown;
          start_ms?: unknown;
          end_ms?: unknown;
          placement?: unknown;
        };
        const startMs = readNumber(title.start_ms);
        const endMs = readNumber(title.end_ms);
        const text = readText(title.text).trim();
        if (typeof title.id !== "string" || text === "" || startMs === null || endMs === null || endMs <= startMs) {
          continue;
        }
        titles.push({
          id: title.id,
          text,
          startMs,
          endMs,
          placement: readPlacement(title.placement),
        });
      }
    }

    const editRows = await admin
      .from("merge_captions")
      .select("line_id, text, placement")
      .eq("episode_id", episodeId)
      .eq("organization_id", organizationId);
    const edits = new Map<string, { text: string; placement: "top" | "middle" | "bottom" }>();
    if (!editRows.error && Array.isArray(editRows.data)) {
      for (const row of editRows.data) {
        if (!row || typeof row !== "object") continue;
        const edit = row as { line_id?: unknown; text?: unknown; placement?: unknown };
        const text = readText(edit.text).trim();
        if (typeof edit.line_id !== "string" || text === "") continue;
        edits.set(edit.line_id, { text, placement: readPlacement(edit.placement) });
      }
    }

    const captions: MergeCaptionCard[] = [];
    for (const shot of shots) {
      for (const line of linesByShot.get(shot.id) ?? []) {
        const edit = edits.get(line.id);
        captions.push({
          lineId: line.id,
          shotNumber: shot.number,
          delivery: line.delivery,
          text: edit?.text ?? line.text ?? "",
          placement: edit?.placement ?? "bottom",
        });
      }
    }

    return { readable: true, cards, films, doneShots, candidates, beds, titles, captions };
  } catch {
    return emptyBoard;
  }
}
