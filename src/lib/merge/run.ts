import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { captionTrack, type CaptionEdit, type TitlePlacement } from "./captions";
import { filmStitchFailedMessage, ffmpegMissingMessage, filmArguments, mergeFrameSize, posterArguments, spawnFfmpeg, type FilmTitle } from "./ffmpeg";
import { mixPlan, type MixLine, type MixShotInput } from "./mix";
import { captionsObjectPath, filmStoragePaths } from "./plan";
import type { LineDelivery } from "../domain/shot";
import { createAdminClient } from "../supabase/admin";

export type MergeRunInput = {
  organizationId: string;
  projectId: string;
  episodeId: string;
  jobId: string;
  shotIds: readonly string[];
  resolution: string;
  aspect: string;
};

function readPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function readDuration(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) > 0) {
    return Number(value);
  }
  return 0;
}

function isDelivery(value: string): value is LineDelivery {
  return value === "on_camera" || value === "vo" || value === "os" || value === "phone";
}

function isPlacement(value: string): value is TitlePlacement {
  return value === "top" || value === "middle" || value === "bottom";
}

function readLineText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function fileExtension(storagePath: string): string {
  const base = storagePath.split("/").pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "bin";
  const extension = base.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]+$/.test(extension) ? extension : "bin";
}

async function saveObject(
  admin: ReturnType<typeof createAdminClient>,
  storagePath: string,
  localPath: string,
): Promise<boolean> {
  const downloaded = await admin.storage.from("productions").download(storagePath);
  if (downloaded.error || !downloaded.data) return false;
  await writeFile(localPath, Buffer.from(await downloaded.data.arrayBuffer()));
  return true;
}

export async function runMergeJob(input: MergeRunInput): Promise<void> {
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return;
  }

  let settled = false;
  const fail = async (message: string) => {
    if (settled) return;
    settled = true;
    try {
      await admin
        .from("jobs")
        .update({
          status: "failed",
          failure_code: message === ffmpegMissingMessage ? "ffmpeg_missing" : "merge_failed",
          failure_reason: message,
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.jobId)
        .eq("organization_id", input.organizationId);
    } catch {
      return;
    }
  };

  let dir: string | null = null;
  try {
    const running = await admin
      .from("jobs")
      .update({
        status: "running",
        failure_code: null,
        failure_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.jobId)
      .eq("organization_id", input.organizationId)
      .eq("status", "queued");
    if (running.error) {
      await fail(filmStitchFailedMessage);
      return;
    }

    const takes = await admin
      .from("takes")
      .select("shot_id, kind, main, failure_reason, storage_path")
      .eq("organization_id", input.organizationId)
      .in("shot_id", [...input.shotIds]);
    if (takes.error || !Array.isArray(takes.data)) {
      await fail(filmStitchFailedMessage);
      return;
    }

    const videoPaths = new Map<string, string>();
    for (const row of takes.data) {
      if (!row || typeof row !== "object") continue;
      const take = row as {
        shot_id?: unknown;
        kind?: unknown;
        main?: unknown;
        failure_reason?: unknown;
        storage_path?: unknown;
      };
      if (take.kind !== "video" || take.main !== true || take.failure_reason != null) continue;
      if (typeof take.shot_id !== "string" || typeof take.storage_path !== "string") continue;
      const path = take.storage_path.trim();
      if (path === "") continue;
      videoPaths.set(take.shot_id, path);
    }

    dir = await mkdtemp(join(tmpdir(), "dramabox-merge-"));
    const locals: string[] = [];
    for (let index = 0; index < input.shotIds.length; index += 1) {
      const shotId = input.shotIds[index] ?? "";
      const storagePath = videoPaths.get(shotId);
      if (!storagePath) {
        await fail(filmStitchFailedMessage);
        return;
      }
      const downloaded = await admin.storage.from("productions").download(storagePath);
      if (downloaded.error || !downloaded.data) {
        await fail(filmStitchFailedMessage);
        return;
      }
      const local = join(dir, `${index}.mp4`);
      await writeFile(local, Buffer.from(await downloaded.data.arrayBuffer()));
      locals.push(local);
    }

    const shotRows = await admin
      .from("shots")
      .select("id, number, duration_ms, sound_cue")
      .eq("organization_id", input.organizationId)
      .in("id", [...input.shotIds]);
    const lineRows = await admin
      .from("spoken_lines")
      .select("id, shot_id, delivery, stem_path, text")
      .eq("organization_id", input.organizationId)
      .in("shot_id", [...input.shotIds])
      .order("id", { ascending: true });
    const audioRow = await admin
      .from("episode_audio")
      .select("music_path, effects_path, room_path")
      .eq("episode_id", input.episodeId)
      .eq("organization_id", input.organizationId)
      .maybeSingle();
    if (shotRows.error || lineRows.error || audioRow.error || !Array.isArray(shotRows.data) || !Array.isArray(lineRows.data)) {
      await fail(filmStitchFailedMessage);
      return;
    }

    const shotById = new Map<string, { number: number; durationMs: number; soundCue: string | null }>();
    for (const row of shotRows.data) {
      if (!row || typeof row !== "object") continue;
      const shot = row as { id?: unknown; number?: unknown; duration_ms?: unknown; sound_cue?: unknown };
      if (typeof shot.id !== "string") continue;
      const number = readDuration(shot.number);
      shotById.set(shot.id, {
        number: number > 0 ? Math.trunc(number) : 0,
        durationMs: readDuration(shot.duration_ms),
        soundCue: readPath(shot.sound_cue),
      });
    }
    const linesByShot = new Map<string, MixLine[]>();
    const captionLinesByShot = new Map<string, { id: string; delivery: LineDelivery; text: string }[]>();
    for (const row of lineRows.data) {
      if (!row || typeof row !== "object") continue;
      const line = row as { id?: unknown; shot_id?: unknown; delivery?: unknown; stem_path?: unknown; text?: unknown };
      if (typeof line.shot_id !== "string" || typeof line.delivery !== "string" || !isDelivery(line.delivery)) continue;
      const list = linesByShot.get(line.shot_id) ?? [];
      list.push({ delivery: line.delivery, stemPath: readPath(line.stem_path) });
      linesByShot.set(line.shot_id, list);
      if (typeof line.id !== "string" || line.id.trim() === "") continue;
      const captions = captionLinesByShot.get(line.shot_id) ?? [];
      captions.push({ id: line.id, delivery: line.delivery, text: readLineText(line.text) });
      captionLinesByShot.set(line.shot_id, captions);
    }
    const beds = audioRow.data as { music_path?: unknown; effects_path?: unknown; room_path?: unknown } | null;
    const mixShots: MixShotInput[] = input.shotIds.map((shotId, index) => {
      const shot = shotById.get(shotId);
      return {
        number: shot?.number && shot.number > 0 ? shot.number : index + 1,
        picturePath: locals[index] ?? "",
        durationMs: shot?.durationMs ?? 0,
        soundCue: shot?.soundCue ?? null,
        lines: linesByShot.get(shotId) ?? [],
      };
    });
    const planned = mixPlan(mixShots, {
      musicPath: readPath(beds?.music_path),
      effectsPath: readPath(beds?.effects_path),
      roomPath: readPath(beds?.room_path),
    });

    const speechFiles: { file: string; startMs: number }[] = [];
    for (let index = 0; index < planned.speech.length; index += 1) {
      const entry = planned.speech[index];
      if (!entry) continue;
      const local = join(dir, `speech-${index}.${fileExtension(entry.path)}`);
      const saved = await saveObject(admin, entry.path, local);
      if (!saved) {
        await fail(filmStitchFailedMessage);
        return;
      }
      speechFiles.push({ file: local, startMs: entry.startMs });
    }

    let musicFile: string | null = null;
    if (planned.music) {
      const local = join(dir, `music.${fileExtension(planned.music.path)}`);
      const saved = await saveObject(admin, planned.music.path, local);
      if (!saved) {
        await fail(filmStitchFailedMessage);
        return;
      }
      musicFile = local;
    }

    let effectsFile: string | null = null;
    if (planned.effects && planned.cues.length > 0) {
      const local = join(dir, `effects.${fileExtension(planned.effects.path)}`);
      const saved = await saveObject(admin, planned.effects.path, local);
      if (!saved) {
        await fail(filmStitchFailedMessage);
        return;
      }
      effectsFile = local;
    }

    let roomFile: string | null = null;
    if (planned.room) {
      const local = join(dir, `room.${fileExtension(planned.room.path)}`);
      const saved = await saveObject(admin, planned.room.path, local);
      if (!saved) {
        await fail(filmStitchFailedMessage);
        return;
      }
      roomFile = local;
    }

    const titleRows = await admin
      .from("merge_titles")
      .select("text, start_ms, end_ms, placement")
      .eq("episode_id", input.episodeId)
      .eq("organization_id", input.organizationId)
      .order("start_ms", { ascending: true });
    const editRows = await admin
      .from("merge_captions")
      .select("line_id, text, placement")
      .eq("episode_id", input.episodeId)
      .eq("organization_id", input.organizationId);
    if (titleRows.error || editRows.error || !Array.isArray(titleRows.data) || !Array.isArray(editRows.data)) {
      await fail(filmStitchFailedMessage);
      return;
    }

    const titles: FilmTitle[] = [];
    for (const row of titleRows.data) {
      if (!row || typeof row !== "object") continue;
      const title = row as { text?: unknown; start_ms?: unknown; end_ms?: unknown; placement?: unknown };
      if (typeof title.text !== "string" || title.text.trim() === "") continue;
      if (typeof title.placement !== "string" || !isPlacement(title.placement)) continue;
      const startMs = readDuration(title.start_ms);
      const endMs = readDuration(title.end_ms);
      if (endMs <= startMs) continue;
      titles.push({ text: title.text, startMs: Math.trunc(startMs), endMs: Math.trunc(endMs), placement: title.placement });
    }

    const edits: CaptionEdit[] = [];
    for (const row of editRows.data) {
      if (!row || typeof row !== "object") continue;
      const edit = row as { line_id?: unknown; text?: unknown; placement?: unknown };
      if (typeof edit.line_id !== "string" || typeof edit.text !== "string") continue;
      edits.push({
        lineId: edit.line_id,
        text: edit.text,
        placement: typeof edit.placement === "string" && isPlacement(edit.placement) ? edit.placement : "bottom",
      });
    }

    const size = mergeFrameSize(input.resolution, input.aspect);
    const objects = filmStoragePaths(input);
    const captionsPath = captionsObjectPath(objects.film);
    const filmFile = join(dir, "film.mp4");
    const posterFile = join(dir, "poster.jpg");
    const captionsFile = join(dir, "captions.vtt");
    const vtt = captionTrack(
      input.shotIds.map((shotId) => ({
        durationMs: shotById.get(shotId)?.durationMs ?? 0,
        lines: captionLinesByShot.get(shotId) ?? [],
      })),
      edits,
    );
    await writeFile(captionsFile, vtt, "utf8");
    const filmed = await spawnFfmpeg(
      filmArguments({
        inputs: locals,
        width: size.width,
        height: size.height,
        outputPath: filmFile,
        titles,
        mix: {
          speech: speechFiles,
          musicFile,
          effectsFile,
          effectStarts: planned.cues.map((cue) => cue.startMs),
          roomFile,
          dialogue: planned.dialogue,
        },
      }),
    );
    if (!filmed.ok) {
      await fail(filmed.message);
      return;
    }
    const poster = await spawnFfmpeg(posterArguments(filmFile, posterFile));
    if (!poster.ok) {
      await fail(poster.message);
      return;
    }

    const uploaded: string[] = [];
    const filmUpload = await admin.storage.from("productions").upload(objects.film, await readFile(filmFile), {
      contentType: "video/mp4",
      upsert: true,
    });
    if (filmUpload.error) {
      await fail(filmStitchFailedMessage);
      return;
    }
    uploaded.push(objects.film);
    const posterUpload = await admin.storage.from("productions").upload(objects.poster, await readFile(posterFile), {
      contentType: "image/jpeg",
      upsert: true,
    });
    if (posterUpload.error) {
      await admin.storage.from("productions").remove(uploaded);
      await fail(filmStitchFailedMessage);
      return;
    }
    uploaded.push(objects.poster);
    const captionsUpload = await admin.storage.from("productions").upload(captionsPath, await readFile(captionsFile), {
      contentType: "text/vtt",
      upsert: true,
    });
    if (captionsUpload.error) {
      await admin.storage.from("productions").remove(uploaded);
      await fail(filmStitchFailedMessage);
      return;
    }
    uploaded.push(captionsPath);

    const previous = await admin
      .from("projects")
      .select("cover_path")
      .eq("id", input.projectId)
      .eq("organization_id", input.organizationId)
      .maybeSingle();
    const previousCover =
      previous.data && typeof (previous.data as { cover_path?: unknown }).cover_path === "string"
        ? (previous.data as { cover_path: string }).cover_path
        : null;

    const inserted = await admin.from("merges").insert({
      organization_id: input.organizationId,
      episode_id: input.episodeId,
      job_id: input.jobId,
      shot_ids: [...input.shotIds],
      storage_path: objects.film,
      poster_path: objects.poster,
    });
    if (inserted.error) {
      await admin.storage.from("productions").remove(uploaded);
      await fail(filmStitchFailedMessage);
      return;
    }

    const cover = await admin
      .from("projects")
      .update({ cover_path: objects.poster })
      .eq("id", input.projectId)
      .eq("organization_id", input.organizationId);
    if (cover.error) {
      await admin.from("merges").delete().eq("job_id", input.jobId).eq("organization_id", input.organizationId);
      await admin.storage.from("productions").remove(uploaded);
      await fail(filmStitchFailedMessage);
      return;
    }

    const done = await admin
      .from("jobs")
      .update({
        status: "succeeded",
        output_path: objects.film,
        failure_code: null,
        failure_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", input.jobId)
      .eq("organization_id", input.organizationId);
    if (done.error) {
      await admin.from("merges").delete().eq("job_id", input.jobId).eq("organization_id", input.organizationId);
      await admin
        .from("projects")
        .update({ cover_path: previousCover })
        .eq("id", input.projectId)
        .eq("organization_id", input.organizationId);
      await admin.storage.from("productions").remove(uploaded);
      await fail(filmStitchFailedMessage);
    }
  } catch {
    await fail(filmStitchFailedMessage);
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
