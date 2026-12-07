import type { ShotStatus } from "../domain/shot";
import { createAdminClient } from "../supabase/admin";
import { createClient } from "../supabase/server";
import { coverageWrites, shotIsDraft, type CoverageInput, type CoverageWrite } from "./coverage";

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

async function persistCoverage(organizationId: string, writes: readonly CoverageWrite[]): Promise<void> {
  if (writes.length === 0) return;
  const admin = createAdminClient();
  for (const write of writes) {
    let query = admin
      .from("shots")
      .update({
        status: write.status,
        block_reason: write.blockReason,
        coverage_override: write.coverageOverride,
      })
      .eq("id", write.shotId)
      .eq("organization_id", organizationId);
    query = write.status === "ready" ? query.eq("status", "ready") : query.in("status", [...writableStatuses]);
    const saved = await query;
    if (saved.error) throw new Error("coverage_save_failed");
  }
}

export async function applyEpisodeCoverage(
  supabase: StudioClient,
  organizationId: string,
  episodeId: string,
  persist: (organizationId: string, writes: readonly CoverageWrite[]) => Promise<void> = persistCoverage,
): Promise<CoverageWrite[]> {
  const shotRows = await supabase
    .from("shots")
    .select(
      "id, number, status, block_reason, coverage_override, scene_asset_id, shot_type, camera_angle",
    )
    .eq("episode_id", episodeId)
    .eq("organization_id", organizationId);
  if (shotRows.error || !Array.isArray(shotRows.data)) return [];

  const shots: {
    id: string;
    number: number;
    status: ShotStatus;
    blockReason: string | null;
    coverageOverride: boolean;
    sceneAssetId: string | null;
    shotType: string;
    cameraAngle: string;
  }[] = [];
  for (const row of shotRows.data) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    const number = shotNumber(record.number);
    if (
      typeof record.id !== "string" ||
      number === null ||
      !isShotStatus(record.status) ||
      typeof record.coverage_override !== "boolean" ||
      typeof record.shot_type !== "string" ||
      typeof record.camera_angle !== "string"
    ) {
      continue;
    }
    shots.push({
      id: record.id,
      number,
      status: record.status,
      blockReason: textOrNull(record.block_reason),
      coverageOverride: record.coverage_override,
      sceneAssetId: textOrNull(record.scene_asset_id),
      shotType: record.shot_type,
      cameraAngle: record.camera_angle,
    });
  }
  if (shots.length === 0) return [];

  const shotIds = shots.map((shot) => shot.id);
  const performerRows = await supabase
    .from("shot_performers")
    .select("shot_id, asset_id")
    .eq("organization_id", organizationId)
    .in("shot_id", shotIds);
  if (performerRows.error || !Array.isArray(performerRows.data)) return [];

  const performers: { shotId: string; assetId: string }[] = [];
  for (const row of performerRows.data) {
    if (!row || typeof row !== "object") continue;
    const record = row as Record<string, unknown>;
    if (typeof record.shot_id !== "string" || typeof record.asset_id !== "string") continue;
    performers.push({ shotId: record.shot_id, assetId: record.asset_id });
  }

  const sceneIds = [...new Set(shots.flatMap((shot) => (shot.sceneAssetId ? [shot.sceneAssetId] : [])))];
  const assetIds = [...new Set([...performers.map((row) => row.assetId), ...sceneIds])];
  const sheets = new Map<string, string | null>();
  if (assetIds.length > 0) {
    const assetRows = await supabase
      .from("assets")
      .select("id, kind, sheet_approved_at")
      .eq("organization_id", organizationId)
      .in("id", assetIds);
    if (assetRows.error || !Array.isArray(assetRows.data)) return [];
    for (const row of assetRows.data) {
      if (!row || typeof row !== "object") continue;
      const record = row as Record<string, unknown>;
      if (typeof record.id !== "string" || record.kind !== "character") continue;
      sheets.set(record.id, textOrNull(record.sheet_approved_at));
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

  const inputs: CoverageInput[] = shots.map((shot) => {
    const bound = performers.filter((row) => row.shotId === shot.id);
    const sceneStillApproved = shot.sceneAssetId !== null && approvedScenes.has(shot.sceneAssetId);
    return {
      id: shot.id,
      number: shot.number,
      sceneAssetId: shot.sceneAssetId,
      shotType: shot.shotType,
      cameraAngle: shot.cameraAngle,
      status: shot.status,
      blockReason: shot.blockReason,
      coverageOverride: shot.coverageOverride,
      draft: shotIsDraft({
        sheetApprovedAt: bound.map((performer) => sheets.get(performer.assetId) ?? null),
        sceneHasApprovedStill: sceneStillApproved,
      }),
    };
  });

  const writes = coverageWrites(inputs);
  try {
    await persist(organizationId, writes);
  } catch {
    return writes;
  }
  return writes;
}
