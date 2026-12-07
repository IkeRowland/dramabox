import { Suspense } from "react";
import { RebuildStoryboardButton } from "../../../../../components/shots/RebuildStoryboardButton";
import { VideoProduction } from "../../../../../components/shots/VideoProduction";
import { BlockedRow } from "../../../../../components/studio/BlockedRow";
import { StudioShell } from "../../../../../components/studio/StudioShell";
import { stageBlocks } from "../../../../../components/studio/stage-blocks";
import { SuspendedAccount } from "../../../../../components/studio/SuspendedAccount";
import type { Fact } from "../../../../../lib/domain/fact";
import type { LineDelivery, Shot, ShotCoverage, ShotPerformer, ShotProp, ShotStatus, SpokenLine } from "../../../../../lib/domain/shot";
import { mapFactRow } from "../../../../../lib/facts/save-fact";
import { buildShotPrompt, buildTransitionPrompt } from "../../../../../lib/prompts/build";
import { applyEpisodeCoverage } from "../../../../../lib/shots/apply-coverage";
import { applyEpisodeEyeline } from "../../../../../lib/shots/apply-eyeline";
import type { CoverageWrite } from "../../../../../lib/shots/coverage";
import {
  proposalNeedsWrite,
  proposeDirection,
  sceneStillMissingReason,
  type DirectionProposal,
  type DirectionShot,
  type EyelineWrite,
} from "../../../../../lib/shots/direction";
import {
  aspectRatioLabel,
  builtFromEarlierLock,
  latestClipStatus,
  newestClipFailureReason,
  rebuildStoryboardEnabled,
  referenceCount,
  spokenLineText,
  storyboardNotReadyReason,
  type ProductionShot,
} from "../../../../../lib/shots/production";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import {
  frameChoiceList,
  imageFileIdsForAssets,
  type FrameChoice,
  type ShotRefKind,
  type ShotTrayItem,
} from "../../../../../lib/shots/refs";
import {
  appendFactLines,
  boundScenePlace,
  isReferenceStateReason,
  referenceSourceStatement,
  referenceSpanBlock,
  sceneNumberForShot,
  shotFactLines,
} from "../../../../../lib/shots/scene-state";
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
      typeof record.coverage_override !== "boolean" ||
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
      coverageOverride: record.coverage_override,
      promptOverride: textOrNull(record.prompt_override),
      sceneAssetId: textOrNull(record.scene_asset_id),
      sceneNumber: textOrNull(record.scene_number),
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

const shotRefKinds: readonly ShotRefKind[] = ["first_frame", "last_frame", "image", "video", "audio"];

function isShotRefKind(value: unknown): value is ShotRefKind {
  return typeof value === "string" && shotRefKinds.includes(value as ShotRefKind);
}

function mapApprovedFiles(rows: unknown): { id: string; assetId: string; role: string; approved: boolean }[] {
  if (!Array.isArray(rows)) return [];
  const files: { id: string; assetId: string; role: string; approved: boolean }[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.asset_id !== "string" || typeof record.role !== "string") {
      continue;
    }
    if (record.approved !== true) continue;
    files.push({ id: record.id, assetId: record.asset_id, role: record.role, approved: true });
  }
  return files;
}

function mapShotRefs(rows: unknown): Map<string, ShotTrayItem[]> {
  const trays = new Map<string, ShotTrayItem[]>();
  if (!Array.isArray(rows)) return trays;
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.shot_id !== "string" || !isShotRefKind(record.kind)) continue;
    if (typeof record.blocked !== "boolean") continue;
    const item: ShotTrayItem = {
      id: record.id,
      kind: record.kind,
      assetFileId: typeof record.asset_file_id === "string" ? record.asset_file_id : null,
      blocked: record.blocked,
      blockReason: typeof record.block_reason === "string" ? record.block_reason : null,
    };
    const list = trays.get(record.shot_id) ?? [];
    list.push(item);
    trays.set(record.shot_id, list);
  }
  return trays;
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
      typeof record.emotion !== "string"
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

type ClipJob = {
  shotId: string;
  stage: string;
  status: string;
  outputPath: string | null;
  createdAt: string | null;
  failureReason: string | null;
};

function mapClipJobs(rows: unknown): ClipJob[] {
  if (!Array.isArray(rows)) return [];
  const jobs: ClipJob[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (typeof record.shot_id !== "string" || typeof record.status !== "string") continue;
    if (record.stage !== "motion" && record.stage !== "video") continue;
    jobs.push({
      shotId: record.shot_id,
      stage: record.stage,
      status: record.status,
      outputPath: typeof record.output_path === "string" ? record.output_path : null,
      createdAt: typeof record.created_at === "string" ? record.created_at : null,
      failureReason: typeof record.failure_reason === "string" ? record.failure_reason : null,
    });
  }
  return jobs;
}

function screenDirectionOf(value: string | null): DirectionShot["performers"][number]["screenDirection"] {
  if (value === "left" || value === "right" || value === "camera") return value;
  return null;
}

function cameraSideOf(value: string | null): DirectionShot["cameraSide"] {
  if (value === "a" || value === "b") return value;
  return null;
}

function directionShots(
  shots: readonly Shot[],
  performers: readonly ShotPerformer[],
  assets: readonly NamedAsset[],
  approvedSceneIds: ReadonlySet<string>,
): DirectionShot[] {
  const byId = new Map(assets.map((asset) => [asset.id, asset]));
  return shots.map((shot) => ({
    id: shot.id,
    number: shot.number,
    description: shot.description,
    cameraSide: cameraSideOf(shot.cameraSide),
    status: shot.status,
    blockReason: shot.blockReason,
    sceneStillApproved: shot.sceneAssetId !== null && approvedSceneIds.has(shot.sceneAssetId),
    performers: performers.flatMap((row) => {
      if (row.shotId !== shot.id) return [];
      const asset = byId.get(row.assetId);
      if (!asset || asset.kind !== "character") return [];
      return [
        {
          assetId: row.assetId,
          name: asset.name,
          screenDirection: screenDirectionOf(row.screenDirection),
          lookTarget: row.lookTarget,
        },
      ];
    }),
  }));
}

function rememberProposal(shot: Shot, performers: ShotPerformer[], proposal: DirectionProposal) {
  if (proposal.blocked) {
    if (shot.status === "draft" || shot.status === "blocked" || shot.status === "ready") {
      shot.status = "blocked";
      shot.blockReason = sceneStillMissingReason;
    }
    return;
  }
  if (proposal.cameraSide && shot.cameraSide === null) shot.cameraSide = proposal.cameraSide;
  for (const write of proposal.performers) {
    const row = performers.find((item) => item.shotId === shot.id && item.assetId === write.assetId);
    if (!row) continue;
    if (write.screenDirection && row.screenDirection === null) row.screenDirection = write.screenDirection;
    if (write.lookTarget && (row.lookTarget === null || row.lookTarget.trim() === "")) {
      row.lookTarget = write.lookTarget;
    }
  }
  if (shot.status === "blocked" && shot.blockReason === sceneStillMissingReason) {
    shot.status = "draft";
    shot.blockReason = null;
  }
}

function rememberEyeline(shots: Shot[], writes: readonly EyelineWrite[]) {
  for (const write of writes) {
    const shot = shots.find((item) => item.id === write.shotId);
    if (!shot) continue;
    shot.status = write.status;
    shot.blockReason = write.blockReason;
    shot.directionOverride = write.directionOverride;
  }
}

function rememberCoverage(shots: Shot[], writes: readonly CoverageWrite[]) {
  for (const write of writes) {
    const shot = shots.find((item) => item.id === write.shotId);
    if (!shot) continue;
    shot.status = write.status;
    shot.blockReason = write.blockReason;
    shot.coverageOverride = write.coverageOverride;
  }
}

async function storeProposedDirection(
  supabase: Awaited<ReturnType<typeof createClient>>,
  organizationId: string,
  shots: Shot[],
  performers: ShotPerformer[],
  assets: readonly NamedAsset[],
) {
  const sceneIds = [...new Set(shots.flatMap((shot) => (shot.sceneAssetId ? [shot.sceneAssetId] : [])))];
  const approvedSceneIds = new Set<string>();
  if (sceneIds.length > 0) {
    const files = await supabase
      .from("asset_files")
      .select("asset_id")
      .eq("organization_id", organizationId)
      .eq("role", "still")
      .eq("approved", true)
      .in("asset_id", sceneIds);
    if (files.error) return;
    if (Array.isArray(files.data)) {
      for (const row of files.data) {
        const assetId = (row as { asset_id?: unknown }).asset_id;
        if (typeof assetId === "string") approvedSceneIds.add(assetId);
      }
    }
  }
  const proposals = proposeDirection(directionShots(shots, performers, assets, approvedSceneIds));
  const pending = proposals.filter((proposal) => {
    const shot = shots.find((item) => item.id === proposal.shotId);
    return shot ? proposalNeedsWrite(shot, proposal) : false;
  });
  if (pending.length === 0) return;
  const saved = await supabase.rpc("apply_proposed_shot_directions", {
    proposals: pending.map((proposal) => ({
      shotId: proposal.shotId,
      blocked: proposal.blocked,
      cameraSide: proposal.cameraSide,
      performers: proposal.performers,
    })),
  });
  if (saved.error) return;
  for (const proposal of pending) {
    const shot = shots.find((item) => item.id === proposal.shotId);
    if (!shot) continue;
    rememberProposal(shot, performers, proposal);
  }
}

function productionShots(
  shots: readonly Shot[],
  performers: readonly ShotPerformer[],
  props: readonly ShotProp[],
  lines: readonly SpokenLine[],
  assets: readonly NamedAsset[],
  placeNames: ReadonlyMap<string, string>,
  earlierLock: boolean,
  clipJobs: readonly ClipJob[],
  imageFileIds: ReadonlyMap<string, string> = new Map(),
  trays: ReadonlyMap<string, ShotTrayItem[]> = new Map(),
  sheetApprovedAt: ReadonlyMap<string, string | null> = new Map(),
  approvedSceneStills: ReadonlySet<string> = new Set(),
  stillTakes: ReadonlyMap<string, { id: string; approved: boolean; createdAt?: string }> = new Map(),
  motionTakes: ReadonlyMap<string, { id: string; approved: boolean; createdAt?: string }> = new Map(),
  videoTakes: ReadonlyMap<string, { id: string; main: boolean; failureReason: string | null; createdAt: string }[]> = new Map(),
  alignment: ReadonlyMap<string, boolean> | null = null,
  playableShotIds: ReadonlySet<string> | null = null,
  script = "",
  facts: readonly Fact[] = [],
  assetFacts: ReadonlyMap<string, { location: string; time: string }> = new Map(),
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
    const storedPlace = sceneAsset ? assetFacts.get(sceneAsset.id) : undefined;
    const place = sceneAsset
      ? boundScenePlace({
          name: sceneAsset.name,
          location: storedPlace?.location,
          time: storedPlace?.time,
        })
      : { location: "", time: "" };
    const sceneNumber = sceneAsset
      ? sceneNumberForShot({
          script,
          location: place.location,
          time: place.time,
          stored: shot.sceneNumber,
        })
      : null;
    const factLines = sceneNumber ? shotFactLines(facts, sceneNumber) : [];
    const picture = appendFactLines(shot.promptOverride !== null ? shot.promptOverride : derived, factLines);
    const named = [...characters, ...(sceneAsset ? [sceneAsset] : []), ...boundProps];
    const references = named.map((asset) => {
      const kind = asset.kind === "character" ? "wardrobe" : asset.kind === "prop" ? "prop" : null;
      const statement = kind && sceneNumber ? referenceSourceStatement(facts, asset.name, kind) : "";
      const block =
        kind && sceneNumber
          ? referenceSpanBlock({ statement, facts, sceneNumber, subject: asset.name })
          : { blocked: false, blockReason: null };
      return {
        id: asset.id,
        name: asset.name,
        fileId: imageFileIds.get(asset.id) ?? null,
        blocked: block.blocked,
        blockReason: block.blockReason,
      };
    });
    const stateReason = references.find((item) => isReferenceStateReason(item.blockReason))?.blockReason ?? null;
    const clips = clipJobs.filter((job) => job.shotId === shot.id);
    const videos = (videoTakes.get(shot.id) ?? [])
      .slice()
      .sort((left, right) => (left.createdAt < right.createdAt ? -1 : left.createdAt > right.createdAt ? 1 : 0));
    const still = stillTakes.get(shot.id) ?? null;
    const motion = motionTakes.get(shot.id) ?? null;
    const mainVideo = videos.find((item) => item.main && item.failureReason === null) ?? null;
    const hasVideoFile = playableShotIds === null ? mainVideo !== null : playableShotIds.has(shot.id);
    const stillTakeId =
      alignment === null ? undefined : alignment.get(shot.id) === true && still ? still.id : "";
    return {
      id: shot.id,
      number: shot.number,
      description: shot.description,
      atmosphere: shot.atmosphere,
      shotType: shot.shotType,
      cameraAngle: shot.cameraAngle,
      cameraMovement: shot.cameraMovement,
      durationMs: shot.durationMs,
      videoPrompt: picture === "" ? null : picture,
      spokenLines: lines
        .filter((line) => line.shotId === shot.id)
        .map((line) => {
          const speaker = byId.get(line.speakerAssetId);
          return speaker ? spokenLineText(speaker.name, line.text) : null;
        })
        .filter((line): line is string => line !== null),
      references,
      tray: trays.get(shot.id) ?? [],
      referenceCount: referenceCount({
        characterIds: characters.map((asset) => asset.id),
        sceneAssetId: shot.sceneAssetId,
        propIds: boundProps.map((asset) => asset.id),
      }),
      hasVideoFile,
      latestClipStatus: latestClipStatus(clips),
      latestVideoStatus: latestClipStatus(clips.filter((job) => job.stage === "video")),
      clipFailureReason: newestClipFailureReason(clips),
      placeName: sceneAsset?.placeId ? (placeNames.get(sceneAsset.placeId) ?? null) : null,
      coverage: shot.coverage,
      earlierLock,
      cameraSide: cameraSideOf(shot.cameraSide),
      soundCue: shot.soundCue,
      blockReason: shot.blockReason ?? stateReason,
      directionOverride: shot.directionOverride,
      coverageOverride: shot.coverageOverride,
      performers: characters.map((asset) => {
        const row = performers.find((item) => item.shotId === shot.id && item.assetId === asset.id);
        return {
          assetId: asset.id,
          name: asset.name,
          screenDirection: screenDirectionOf(row?.screenDirection ?? null),
          lookTarget: row?.lookTarget ?? null,
        };
      }),
      status: shot.status,
      characterSheetApprovedAt: characters.map((asset) => sheetApprovedAt.get(asset.id) ?? null),
      sceneHasApprovedStill: shot.sceneAssetId !== null && approvedSceneStills.has(shot.sceneAssetId),
      stillTake: still,
      motionTake: motion ? { ...motion, stillTakeId } : null,
      videoTakes: videos.map((item) => ({
        id: item.id,
        main: item.main,
        failureReason: item.failureReason,
      })),
      videoSrc: hasVideoFile ? `/api/shots/${shot.id}/video` : null,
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
  let clipJobs: ClipJob[] = [];
  let imageFileIds = new Map<string, string>();
  let frameChoices: FrameChoice[] = [];
  let trays = new Map<string, ShotTrayItem[]>();
  let approvedFiles: { id: string; assetId: string; role: string; approved: boolean }[] = [];
  const sheetApprovedAt = new Map<string, string | null>();
  const stillTakes = new Map<string, { id: string; approved: boolean; createdAt: string }>();
  const motionTakes = new Map<string, { id: string; approved: boolean; createdAt: string }>();
  const videoTakes = new Map<string, { id: string; main: boolean; failureReason: string | null; createdAt: string }[]>();
  let alignment: Map<string, boolean> | null = null;
  let playableShotIds: Set<string> | null = null;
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
        "id, episode_id, organization_id, number, description, atmosphere, shot_type, camera_angle, camera_movement, sound_cue, duration_ms, camera_side, status, block_reason, direction_override, coverage_override, prompt_override, scene_asset_id, scene_number, coverage, from_shot_id, to_shot_id",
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
          "id, shot_id, organization_id, speaker_asset_id, text, delivery, pace, emotion, face_box, stem_path",
        )
        .eq("organization_id", episode.organizationId)
        .in("shot_id", shotIds);
      if (!lineRows.error) lines = mapLines(lineRows.data, episode.organizationId);
      const refRows = await supabase
        .from("shot_refs")
        .select("id, shot_id, organization_id, kind, asset_file_id, blocked, block_reason")
        .eq("organization_id", episode.organizationId)
        .in("shot_id", shotIds);
      if (!refRows.error) trays = mapShotRefs(refRows.data);
      const takeRows = await supabase
        .from("takes")
        .select("id, shot_id, kind, approved, main, failure_reason, created_at")
        .eq("organization_id", episode.organizationId)
        .in("kind", ["still", "motion", "video"])
        .in("shot_id", shotIds);
      if (!takeRows.error && Array.isArray(takeRows.data)) {
        for (const row of takeRows.data) {
          if (!row || typeof row !== "object") continue;
          const take = row as {
            id?: unknown;
            shot_id?: unknown;
            kind?: unknown;
            approved?: unknown;
            main?: unknown;
            failure_reason?: unknown;
            created_at?: unknown;
          };
          if (
            typeof take.id !== "string" ||
            typeof take.shot_id !== "string" ||
            typeof take.approved !== "boolean" ||
            (take.kind !== "still" && take.kind !== "motion" && take.kind !== "video")
          ) {
            continue;
          }
          const createdAt = typeof take.created_at === "string" ? take.created_at : "";
          if (take.kind === "video") {
            if (typeof take.main !== "boolean") continue;
            const list = videoTakes.get(take.shot_id) ?? [];
            list.push({
              id: take.id,
              main: take.main,
              failureReason: typeof take.failure_reason === "string" ? take.failure_reason : null,
              createdAt,
            });
            videoTakes.set(take.shot_id, list);
            continue;
          }
          const next = { id: take.id, approved: take.approved, createdAt };
          if (take.kind === "still") {
            const current = stillTakes.get(take.shot_id);
            if (!current || createdAt >= current.createdAt) stillTakes.set(take.shot_id, next);
            continue;
          }
          const current = motionTakes.get(take.shot_id);
          if (!current || (next.approved && !current.approved) || (next.approved === current.approved && createdAt >= current.createdAt)) {
            if (current?.approved && !next.approved) continue;
            motionTakes.set(take.shot_id, next);
          }
        }
      }
      try {
        const admin = createAdminClient();
        const stored = await admin
          .from("takes")
          .select("shot_id, kind, approved, main, failure_reason, storage_path, source_still_path")
          .eq("organization_id", episode.organizationId)
          .in("shot_id", shotIds);
        if (!stored.error && Array.isArray(stored.data)) {
          alignment = new Map();
          playableShotIds = new Set();
          const stillPath = new Map<string, string>();
          const motionPath = new Map<string, string>();
          for (const row of stored.data) {
            if (!row || typeof row !== "object") continue;
            const take = row as {
              shot_id?: unknown;
              kind?: unknown;
              approved?: unknown;
              main?: unknown;
              failure_reason?: unknown;
              storage_path?: unknown;
              source_still_path?: unknown;
            };
            if (typeof take.shot_id !== "string") continue;
            const path = typeof take.storage_path === "string" ? take.storage_path.trim() : "";
            if (take.kind === "still" && take.approved === true && path !== "") stillPath.set(take.shot_id, path);
            if (
              take.kind === "motion" &&
              take.approved === true &&
              typeof take.source_still_path === "string" &&
              take.source_still_path.trim() !== ""
            ) {
              motionPath.set(take.shot_id, take.source_still_path.trim());
            }
            if (take.kind === "video" && take.main === true && take.failure_reason == null && path !== "") {
              playableShotIds.add(take.shot_id);
            }
          }
          for (const [shotId, path] of motionPath) {
            alignment.set(shotId, stillPath.get(shotId) === path);
          }
        }
      } catch {
        alignment = null;
        playableShotIds = null;
      }
    }
    const assetIds = assets.map((asset) => asset.id);
    if (assetIds.length > 0) {
      const fileRows = await supabase
        .from("asset_files")
        .select("id, asset_id, role, approved")
        .eq("organization_id", episode.organizationId)
        .eq("approved", true)
        .in("asset_id", assetIds);
      if (!fileRows.error) {
        approvedFiles = mapApprovedFiles(fileRows.data);
        imageFileIds = imageFileIdsForAssets(assets, approvedFiles);
        frameChoices = frameChoiceList(assets, approvedFiles);
      }
      const sheetRows = await supabase
        .from("assets")
        .select("id, sheet_approved_at")
        .eq("organization_id", episode.organizationId)
        .in("id", assetIds);
      if (!sheetRows.error && Array.isArray(sheetRows.data)) {
        for (const row of sheetRows.data) {
          if (!row || typeof row !== "object") continue;
          const asset = row as { id?: unknown; sheet_approved_at?: unknown };
          if (typeof asset.id !== "string") continue;
          sheetApprovedAt.set(asset.id, typeof asset.sheet_approved_at === "string" ? asset.sheet_approved_at : null);
        }
      }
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
    const clipRows = await supabase
      .from("jobs")
      .select("shot_id, stage, status, output_path, failure_reason, created_at")
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId)
      .in("stage", ["motion", "video"])
      .order("created_at", { ascending: false });
    if (!clipRows.error) clipJobs = mapClipJobs(clipRows.data);
    await storeProposedDirection(supabase, episode.organizationId, shots, performers, assets);
    try {
      const eyeline = await applyEpisodeEyeline(supabase, episode.organizationId, episode.id);
      rememberEyeline(shots, eyeline);
      const coverage = await applyEpisodeCoverage(supabase, episode.organizationId, episode.id);
      rememberCoverage(shots, coverage);
      if (coverage.some((write) => write.blockReason === null)) {
        const restored = await applyEpisodeEyeline(supabase, episode.organizationId, episode.id);
        rememberEyeline(shots, restored);
      }
    } catch {
      // The list still renders. The next load applies the same gate again.
    }
  }
  let runningJobs = 0;
  let concurrencyCap = 0;
  const [organization, openJobs] = await Promise.all([
    supabase.from("organizations").select("concurrency_cap").eq("id", episode.organizationId).maybeSingle(),
    supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", episode.organizationId)
      .in("status", ["queued", "running"]),
  ]);
  const capValue = (organization.data as { concurrency_cap?: unknown } | null)?.concurrency_cap;
  if (!organization.error && typeof capValue === "number" && Number.isFinite(capValue)) {
    concurrencyCap = Math.max(0, Math.trunc(capValue));
  }
  if (!openJobs.error && typeof openJobs.count === "number") runningJobs = openJobs.count;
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
  let episodeFacts: Fact[] = [];
  const assetFactPlaces = new Map<string, { location: string; time: string }>();
  if (locked) {
    const factRows = await supabase
      .from("facts")
      .select("id, episode_id, kind, subject, statement, still_true, source_episode_id, from_scene, until_scene")
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId);
    if (!factRows.error && Array.isArray(factRows.data)) {
      episodeFacts = factRows.data.flatMap((row) => {
        const fact = mapFactRow(row);
        return fact ? [fact] : [];
      });
    }
    if (assets.length > 0) {
      const assetFactRows = await supabase
        .from("assets")
        .select("id, facts")
        .eq("organization_id", episode.organizationId)
        .in(
          "id",
          assets.map((asset) => asset.id),
        );
      if (!assetFactRows.error && Array.isArray(assetFactRows.data)) {
        for (const row of assetFactRows.data) {
          if (!row || typeof row !== "object") continue;
          const record = row as { id?: unknown; facts?: unknown };
          if (typeof record.id !== "string") continue;
          const fields =
            record.facts && typeof record.facts === "object" && !Array.isArray(record.facts)
              ? (record.facts as Record<string, unknown>)
              : {};
          assetFactPlaces.set(record.id, {
            location: typeof fields.location === "string" ? fields.location : "",
            time: typeof fields.time === "string" ? fields.time : "",
          });
        }
      }
    }
  }
  const view = productionShots(
    shots,
    performers,
    props,
    lines,
    assets,
    placeNames,
    earlierLock,
    clipJobs,
    imageFileIds,
    trays,
    sheetApprovedAt,
    new Set(approvedFiles.filter((file) => file.role === "still").map((file) => file.assetId)),
    stillTakes,
    motionTakes,
    videoTakes,
    alignment,
    playableShotIds,
    episode.script,
    episodeFacts,
    assetFactPlaces,
  );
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
        projectId={loaded.season.projectId}
        frameChoices={frameChoices}
        shots={view}
        selectedShotId={selected?.id ?? ""}
        rebuild={rebuild}
        runningJobs={runningJobs}
        concurrencyCap={concurrencyCap}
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
