import type { ShotStatus } from "../domain/shot";
import { shotIsDraft } from "./coverage";
import { createAdminClient } from "../supabase/admin";
import { createClient } from "../supabase/server";
import {
  eyelineWrites,
  sceneStillMissingReason,
  type DirectionPerformer,
  type DirectionShot,
  type EyelineInput,
  type EyelineWrite,
  type ScreenDirection,
} from "./direction";

type StudioClient = Awaited<ReturnType<typeof createClient>>;

const writableStatuses = new Set(["draft", "blocked", "ready"]);

function textOrNull(value: unknown): string | null {
  if (value === null) return null;
  return typeof value === "string" ? value : null;
}

function shotNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

function screenDirectionOf(value: unknown): ScreenDirection | null {
  if (value === "left" || value === "right" || value === "camera") return value;
  return null;
}

function isShotStatus(value: unknown): value is ShotStatus {
  return (
    value === "draft" ||
    value === "blocked" ||
    value === "ready" ||
    value === "still_approved" ||
    value === "motion_accepted" ||
    value === "picture_ready"
  );
}

async function persistEyeline(organizationId: string, writes: readonly EyelineWrite[]): Promise<void> {
  if (writes.length === 0) return;
  const admin = createAdminClient();
  for (const write of writes) {
    let query = admin
      .from("shots")
      .update({
        status: write.status,
        block_reason: write.blockReason,
        direction_override: write.directionOverride,
      })
      .eq("id", write.shotId)
      .eq("organization_id", organizationId);
    query = write.status === "ready" ? query.eq("status", "ready") : query.in("status", [...writableStatuses]);
    const saved = await query;
    if (saved.error) throw new Error("eyeline_save_failed");
  }
}

export async function applyEpisodeEyeline(
  supabase: StudioClient,
  organizationId: string,
  episodeId: string,
  persist: (organizationId: string, writes: readonly EyelineWrite[]) => Promise<void> = persistEyeline,
): Promise<EyelineWrite[]> {
  const shotRows = await supabase
    .from("shots")
    .select("id, number, description, status, block_reason, direction_override, scene_asset_id")
    .eq("episode_id", episodeId)
    .eq("organization_id", organizationId);
  if (shotRows.error || !Array.isArray(shotRows.data)) return [];

  const shots: {
    id: string;
    number: number;
    description: string;
    status: ShotStatus;
    blockReason: string | null;
    directionOverride: boolean;
    sceneAssetId: string | null;
  }[] = [];
  for (const row of shotRows.data) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const number = shotNumber(record.number);
    if (
      typeof record.id !== "string" ||
      number === null ||
      typeof record.description !== "string" ||
      !isShotStatus(record.status) ||
      typeof record.direction_override !== "boolean"
    ) {
      continue;
    }
    shots.push({
      id: record.id,
      number,
      description: record.description,
      status: record.status,
      blockReason: textOrNull(record.block_reason),
      directionOverride: record.direction_override,
      sceneAssetId: textOrNull(record.scene_asset_id),
    });
  }
  if (shots.length === 0) return [];

  const shotIds = shots.map((shot) => shot.id);
  const performerRows = await supabase
    .from("shot_performers")
    .select("shot_id, asset_id, screen_direction, look_target")
    .eq("organization_id", organizationId)
    .in("shot_id", shotIds);
  if (performerRows.error || !Array.isArray(performerRows.data)) return [];

  const performerRecords: {
    shotId: string;
    assetId: string;
    screenDirection: ScreenDirection | null;
    lookTarget: string | null;
  }[] = [];
  for (const row of performerRows.data) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (typeof record.shot_id !== "string" || typeof record.asset_id !== "string") continue;
    performerRecords.push({
      shotId: record.shot_id,
      assetId: record.asset_id,
      screenDirection: screenDirectionOf(record.screen_direction),
      lookTarget: textOrNull(record.look_target),
    });
  }

  const sceneIds = [...new Set(shots.flatMap((shot) => (shot.sceneAssetId ? [shot.sceneAssetId] : [])))];
  const assetIds = [...new Set([...performerRecords.map((row) => row.assetId), ...sceneIds])];
  const names = new Map<string, { name: string; kind: string; sheetApprovedAt: string | null }>();
  if (assetIds.length > 0) {
    const assetRows = await supabase
      .from("assets")
      .select("id, name, kind, sheet_approved_at")
      .eq("organization_id", organizationId)
      .in("id", assetIds);
    if (assetRows.error || !Array.isArray(assetRows.data)) return [];
    for (const row of assetRows.data) {
      if (!row || typeof row !== "object") continue;
      const record = row as Record<string, unknown>;
      if (typeof record.id !== "string" || typeof record.name !== "string" || typeof record.kind !== "string") {
        continue;
      }
      names.set(record.id, {
        name: record.name,
        kind: record.kind,
        sheetApprovedAt: textOrNull(record.sheet_approved_at),
      });
    }
  }

  const approvedScenes = new Set<string>();
  if (sceneIds.length > 0) {
    const stills = await supabase
      .from("asset_files")
      .select("asset_id")
      .eq("organization_id", organizationId)
      .eq("role", "still")
      .eq("approved", true)
      .in("asset_id", sceneIds);
    if (stills.error || !Array.isArray(stills.data)) return [];
    for (const row of stills.data) {
      if (!row || typeof row !== "object") continue;
      const assetId = (row as { asset_id?: unknown }).asset_id;
      if (typeof assetId === "string") approvedScenes.add(assetId);
    }
  }

  const inputs: EyelineInput[] = shots.map((shot) => {
    const performers: DirectionPerformer[] = performerRecords.flatMap((row) => {
      if (row.shotId !== shot.id) return [];
      const asset = names.get(row.assetId);
      if (!asset || asset.kind !== "character") return [];
      return [
        {
          assetId: row.assetId,
          name: asset.name,
          screenDirection: row.screenDirection,
          lookTarget: row.lookTarget,
        },
      ];
    });
    const sceneStillApproved = shot.sceneAssetId !== null && approvedScenes.has(shot.sceneAssetId);
    const directionShot: DirectionShot = {
      id: shot.id,
      number: shot.number,
      description: shot.description,
      cameraSide: null,
      status: shot.status,
      blockReason: shot.blockReason,
      sceneStillApproved,
      performers,
    };
    return {
      ...directionShot,
      directionOverride: shot.directionOverride,
      draft: shotIsDraft({
        sheetApprovedAt: performers.map((performer) => names.get(performer.assetId)?.sheetApprovedAt ?? null),
        sceneHasApprovedStill: sceneStillApproved,
      }),
    };
  });

  const writes = eyelineWrites(inputs).filter((write) => {
    if (write.blockReason === sceneStillMissingReason) return false;
    return write.status === "draft" || write.status === "blocked" || write.status === "ready";
  });
  try {
    await persist(organizationId, writes);
  } catch {
    return writes;
  }
  return writes;
}
