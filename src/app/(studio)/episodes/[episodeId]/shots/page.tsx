import { Suspense } from "react";
import { RebuildStoryboardButton } from "../../../../../components/shots/RebuildStoryboardButton";
import { VideoProduction } from "../../../../../components/shots/VideoProduction";
import { BlockedRow } from "../../../../../components/studio/BlockedRow";
import { StudioShell } from "../../../../../components/studio/StudioShell";
import { stageBlocks } from "../../../../../components/studio/stage-blocks";
import { SuspendedAccount } from "../../../../../components/studio/SuspendedAccount";
import type { LineDelivery, Shot, ShotCoverage, ShotPerformer, ShotProp, ShotStatus, SpokenLine } from "../../../../../lib/domain/shot";
import { buildShotPrompt, buildTransitionPrompt, shotVideoPrompt, type ShotSpeechLine } from "../../../../../lib/prompts/build";
import {
  aspectRatioLabel,
  builtFromEarlierLock,
  rebuildStoryboardEnabled,
  spokenLineText,
  storyboardNotReadyReason,
  type ProductionShot,
} from "../../../../../lib/shots/production";
import { createClient } from "../../../../../lib/supabase/server";
import { EpisodeNotFound } from "../episode-not-found";
import { loadEpisode } from "../load-episode";

const shotCoverages: readonly ShotCoverage[] = ["dialogue", "broll", "bridge", "transition"];

function isCoverage(value: unknown): value is ShotCoverage {
  return typeof value === "string" && shotCoverages.includes(value as ShotCoverage);
}

const spokenDeliveries: readonly LineDelivery[] = ["on_camera", "vo", "os", "phone"];

function isDelivery(value: unknown): value is LineDelivery {
  return typeof value === "string" && spokenDeliveries.includes(value as LineDelivery);
}

const shotStatuses: readonly ShotStatus[] = [
  "draft",
  "blocked",
  "ready",
  "still_approved",
  "motion_accepted",
  "picture_ready",
];

function isShotStatus(value: unknown): value is ShotStatus {
  return typeof value === "string" && shotStatuses.includes(value as ShotStatus);
}

function textOrNull(value: unknown): string | null {
  if (value === null) return null;
  return typeof value === "string" ? value : null;
}

function requiredText(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function integer(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

function byCodeUnit(left: string, right: string): number {
  if (left < right) return -1;
  if (right < left) return 1;
  return 0;
}

function queryValue(value: string | string[] | undefined): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value[0] ?? "";
  return "";
}

type NamedAsset = {
  id: string;
  kind: "character" | "scene" | "prop";
  name: string;
  placeId: string | null;
  speechNote: string;
  speechSample: string;
};

function isKind(value: unknown): value is NamedAsset["kind"] {
  return value === "character" || value === "scene" || value === "prop";
}

function firstRecord(value: unknown): Record<string, unknown> | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  return row as Record<string, unknown>;
}

function mapAssets(rows: unknown, organizationId: string, projectId: string): NamedAsset[] {
  if (!Array.isArray(rows)) return [];
  const assets: NamedAsset[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const asset = firstRecord((row as { assets?: unknown }).assets);
    if (!asset) continue;
    if (asset.organization_id !== organizationId || asset.project_id !== projectId) continue;
    if (asset.deleted_at != null) continue;
    if (!isKind(asset.kind) || typeof asset.id !== "string" || typeof asset.name !== "string") continue;
    assets.push({
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      placeId: typeof asset.place_id === "string" ? asset.place_id : null,
      speechNote: typeof asset.speech_note === "string" ? asset.speech_note : "",
      speechSample: typeof asset.speech_sample === "string" ? asset.speech_sample : "",
    });
  }
  return assets;
}

function mapShots(rows: unknown, organizationId: string): Shot[] {
  if (!Array.isArray(rows)) return [];
  const shots: Shot[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const number = integer(record.number);
    const durationMs = integer(record.duration_ms);
    const description = requiredText(record.description);
    const atmosphere = requiredText(record.atmosphere);
    const shotType = requiredText(record.shot_type);
    const cameraAngle = requiredText(record.camera_angle);
    const cameraMovement = requiredText(record.camera_movement);
    if (
      typeof record.id !== "string" ||
      typeof record.episode_id !== "string" ||
      record.organization_id !== organizationId ||
      number === null ||
      durationMs === null ||
      description === null ||
      atmosphere === null ||
      shotType === null ||
      cameraAngle === null ||
      cameraMovement === null ||
      !isShotStatus(record.status) ||
      typeof record.direction_override !== "boolean" ||
      !isCoverage(record.coverage)
    ) {
      continue;
    }
    shots.push({
      id: record.id,
      episodeId: record.episode_id,
      organizationId,
      number,
      description,
      atmosphere,
      shotType,
      cameraAngle,
      cameraMovement,
      soundCue: textOrNull(record.sound_cue),
      durationMs,
      cameraSide: textOrNull(record.camera_side),
      status: record.status,
      blockReason: textOrNull(record.block_reason),
      directionOverride: record.direction_override,
      promptOverride: textOrNull(record.prompt_override),
      sceneAssetId: textOrNull(record.scene_asset_id),
      coverage: record.coverage,
      fromShotId: textOrNull(record.from_shot_id),
      toShotId: textOrNull(record.to_shot_id),
    });
  }
  shots.sort((left, right) => left.number - right.number);
  return shots;
}

function mapPerformers(rows: unknown, organizationId: string): ShotPerformer[] {
  if (!Array.isArray(rows)) return [];
  const performers: ShotPerformer[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (
      typeof record.shot_id !== "string" ||
      typeof record.asset_id !== "string" ||
      record.organization_id !== organizationId
    ) {
      continue;
    }
    performers.push({
      shotId: record.shot_id,
      assetId: record.asset_id,
      organizationId,
      screenDirection: textOrNull(record.screen_direction),
      lookTarget: textOrNull(record.look_target),
    });
  }
  return performers;
}

function mapProps(rows: unknown, organizationId: string): ShotProp[] {
  if (!Array.isArray(rows)) return [];
  const props: ShotProp[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (
      typeof record.shot_id !== "string" ||
      typeof record.asset_id !== "string" ||
      record.organization_id !== organizationId
    ) {
      continue;
    }
    props.push({ shotId: record.shot_id, assetId: record.asset_id, organizationId });
  }
  return props;
}

function mapLines(rows: unknown, organizationId: string): SpokenLine[] {
  if (!Array.isArray(rows)) return [];
  const lines: SpokenLine[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (
      typeof record.id !== "string" ||
      typeof record.shot_id !== "string" ||
      record.organization_id !== organizationId ||
      typeof record.speaker_asset_id !== "string" ||
      typeof record.text !== "string" ||
      !isDelivery(record.delivery) ||
      typeof record.pace !== "string" ||
      typeof record.emotion !== "string" ||
      typeof record.lipsync_accepted !== "boolean"
    ) {
      continue;
    }
    lines.push({
      id: record.id,
      shotId: record.shot_id,
      organizationId,
      speakerAssetId: record.speaker_asset_id,
      text: record.text,
      delivery: record.delivery,
      pace: record.pace,
      emotion: record.emotion,
      faceBox: record.face_box ?? null,
      stemPath: textOrNull(record.stem_path),
      lipsyncAccepted: record.lipsync_accepted,
    });
  }
  return lines;
}

function succeededStoryboardRevision(rows: unknown): string | null | undefined {
  if (!Array.isArray(rows)) return undefined;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as { status?: unknown; script_revision_id?: unknown };
    if (record.status !== "succeeded") continue;
    return typeof record.script_revision_id === "string" ? record.script_revision_id : null;
  }
  return undefined;
}

function jobStatuses(rows: unknown): string[] {
  if (!Array.isArray(rows)) return [];
  const statuses: string[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const status = (row as { status?: unknown }).status;
    if (typeof status === "string") statuses.push(status);
  }
  return statuses;
}

function productionShots(
  shots: readonly Shot[],
  performers: readonly ShotPerformer[],
  props: readonly ShotProp[],
  lines: readonly SpokenLine[],
  assets: readonly NamedAsset[],
  placeNames: ReadonlyMap<string, string>,
  earlierLock: boolean,
): ProductionShot[] {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  const byShotId = new Map(shots.map((shot) => [shot.id, shot]));
  return shots.map((shot) => {
    const characters = performers
      .filter((row) => row.shotId === shot.id)
      .map((row) => byId.get(row.assetId))
      .filter((asset): asset is NamedAsset => asset !== undefined && asset.kind === "character")
      .sort((left, right) => byCodeUnit(left.name, right.name));
    const boundProps = props
      .filter((row) => row.shotId === shot.id)
      .map((row) => byId.get(row.assetId))
      .filter((asset): asset is NamedAsset => asset !== undefined && asset.kind === "prop")
      .sort((left, right) => byCodeUnit(left.name, right.name));
    const scene = shot.sceneAssetId ? byId.get(shot.sceneAssetId) : undefined;
    const sceneAsset = scene && scene.kind === "scene" ? scene : undefined;
    const fromShot = shot.fromShotId ? byShotId.get(shot.fromShotId) : undefined;
    const toShot = shot.toShotId ? byShotId.get(shot.toShotId) : undefined;
    const speechLines: ShotSpeechLine[] = lines
      .filter((line) => line.shotId === shot.id)
      .flatMap((line) => {
        const speaker = byId.get(line.speakerAssetId);
        if (!speaker || speaker.kind !== "character") return [];
        return [
          {
            id: line.id,
            speaker: speaker.name,
            text: line.text,
            delivery: line.delivery,
            speechNote: speaker.speechNote,
            speechSample: speaker.speechSample,
          },
        ];
      });
    const derived =
      shot.coverage === "transition"
        ? fromShot && toShot
          ? buildTransitionPrompt(fromShot.description, toShot.description)
          : ""
        : sceneAsset === undefined
          ? ""
          : buildShotPrompt(
              shot.description,
              shot.durationMs,
              characters.map((asset) => asset.name),
              sceneAsset.name,
              boundProps.map((asset) => asset.name),
            );
    const picture = shot.promptOverride !== null ? shot.promptOverride : derived;
    const composed = picture === "" ? "" : shotVideoPrompt(picture, speechLines);
    const references = [
      ...characters.map((asset) => ({ id: asset.id, name: asset.name })),
      ...(sceneAsset ? [{ id: sceneAsset.id, name: sceneAsset.name }] : []),
      ...boundProps.map((asset) => ({ id: asset.id, name: asset.name })),
    ];
    return {
      id: shot.id,
      number: shot.number,
      description: shot.description,
      atmosphere: shot.atmosphere,
      shotType: shot.shotType,
      cameraAngle: shot.cameraAngle,
      cameraMovement: shot.cameraMovement,
      durationMs: shot.durationMs,
      videoPrompt: composed === "" ? null : composed,
      spokenLines: lines
        .filter((line) => line.shotId === shot.id)
        .map((line) => {
          const speaker = byId.get(line.speakerAssetId);
          return speaker ? spokenLineText(speaker.name, line.text) : null;
        })
        .filter((line): line is string => line !== null),
      references,
      placeName: sceneAsset?.placeId ? (placeNames.get(sceneAsset.placeId) ?? null) : null,
      coverage: shot.coverage,
      earlierLock,
    };
  });
}

export default function ShotsPage({
  params,
  searchParams,
}: {
  params: Promise<{ episodeId: string }>;
  searchParams: Promise<{ shot?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm">Loading episode…</p>}>
      <ShotsStage params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ShotsStage({
  params,
  searchParams,
}: {
  params: Promise<{ episodeId: string }>;
  searchParams: Promise<{ shot?: string | string[] }>;
}) {
  const { episodeId } = await params;
  const query = await searchParams;
  const loaded = await loadEpisode(episodeId);
  if (loaded === "suspended") return <SuspendedAccount />;
  if (!loaded) return <EpisodeNotFound />;

  const episode = loaded.episode;
  const supabase = await createClient();
  const project = await supabase
    .from("projects")
    .select("aspect_ratio")
    .eq("id", loaded.season.projectId)
    .eq("organization_id", episode.organizationId)
    .maybeSingle();
  const projectRow = project.data as { aspect_ratio?: unknown } | null;
  const aspectRatio = aspectRatioLabel(project.error ? null : projectRow?.aspect_ratio);
  const locked = episode.scriptLockedAt !== null;
  let assets: NamedAsset[] = [];
  let shots: Shot[] = [];
  let performers: ShotPerformer[] = [];
  let props: ShotProp[] = [];
  let lines: SpokenLine[] = [];
  let statuses: string[] = [];
  let storyboardRevision: string | null | undefined = undefined;
  if (locked) {
    const linked = await supabase
      .from("episode_assets")
      .select("asset_id, assets(id, project_id, organization_id, kind, name, deleted_at, place_id, speech_note, speech_sample)")
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId);
    if (!linked.error) assets = mapAssets(linked.data, episode.organizationId, loaded.season.projectId);
    const shotRows = await supabase
      .from("shots")
      .select(
        "id, episode_id, organization_id, number, description, atmosphere, shot_type, camera_angle, camera_movement, sound_cue, duration_ms, camera_side, status, block_reason, direction_override, prompt_override, scene_asset_id, coverage, from_shot_id, to_shot_id",
      )
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId);
    if (!shotRows.error) shots = mapShots(shotRows.data, episode.organizationId);
    const shotIds = shots.map((shot) => shot.id);
    if (shotIds.length > 0) {
      const performerRows = await supabase
        .from("shot_performers")
        .select("shot_id, asset_id, organization_id, screen_direction, look_target")
        .eq("organization_id", episode.organizationId)
        .in("shot_id", shotIds);
      if (!performerRows.error) performers = mapPerformers(performerRows.data, episode.organizationId);
      const propRows = await supabase
        .from("shot_props")
        .select("shot_id, asset_id, organization_id")
        .eq("organization_id", episode.organizationId)
        .in("shot_id", shotIds);
      if (!propRows.error) props = mapProps(propRows.data, episode.organizationId);
      const lineRows = await supabase
        .from("spoken_lines")
        .select(
          "id, shot_id, organization_id, speaker_asset_id, text, delivery, pace, emotion, face_box, stem_path, lipsync_accepted",
        )
        .eq("organization_id", episode.organizationId)
        .in("shot_id", shotIds);
      if (!lineRows.error) lines = mapLines(lineRows.data, episode.organizationId);
    }
    const jobs = await supabase
      .from("jobs")
      .select("status, script_revision_id, created_at")
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId)
      .eq("stage", "storyboard")
      .order("created_at", { ascending: false });
    if (!jobs.error) {
      statuses = jobStatuses(jobs.data);
      storyboardRevision = succeededStoryboardRevision(jobs.data);
    }
  }
  const hasCharacter = assets.some((asset) => asset.kind === "character");
  const hasScene = assets.some((asset) => asset.kind === "scene");
  const ready = locked && hasCharacter && hasScene;
  const placeNames = new Map<string, string>();
  if (locked) {
    const placeRows = await supabase
      .from("places")
      .select("id, name")
      .eq("project_id", loaded.season.projectId)
      .eq("organization_id", episode.organizationId);
    if (!placeRows.error && Array.isArray(placeRows.data)) {
      for (const row of placeRows.data) {
        const place = row as { id?: unknown; name?: unknown };
        if (typeof place.id === "string" && typeof place.name === "string") placeNames.set(place.id, place.name);
      }
    }
  }
  const earlierLock = builtFromEarlierLock(storyboardRevision, episode.scriptRevisionId);
  const view = productionShots(shots, performers, props, lines, assets, placeNames, earlierLock);
  const requested = queryValue(query.shot);
  const selected = view.find((shot) => shot.id === requested) ?? view[0] ?? null;
  const rebuild = ready ? (
    <RebuildStoryboardButton
      episodeId={episode.id}
      disabled={!rebuildStoryboardEnabled(ready, statuses)}
    />
  ) : null;
  return (
    <StudioShell projectId={loaded.season.projectId} episode={episode} stagePath="/shots">
      <VideoProduction
        aspectRatio={aspectRatio}
        resolution={episode.resolution}
        episodeId={episode.id}
        shots={view}
        selectedShotId={selected?.id ?? ""}
        rebuild={rebuild}
      >
        {!locked ? (
          <BlockedRow
            reason={stageBlocks.storyboard.reason}
            href={`/episodes/${episode.id}${stageBlocks.storyboard.path}`}
            linkLabel={stageBlocks.storyboard.linkLabel}
          />
        ) : !ready ? (
          <BlockedRow
            reason={storyboardNotReadyReason}
            href={`/episodes/${episode.id}/assets`}
            linkLabel="Back to asset production"
          />
        ) : null}
      </VideoProduction>
    </StudioShell>
  );
}
