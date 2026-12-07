"use server";

import { revalidatePath } from "next/cache";
import { ApiError, requireMember } from "../../../../../lib/auth/require-member";
import type { Fact, FactKind } from "../../../../../lib/domain/fact";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import {
  approvedFrameFile,
  frameUploadDecision,
  referenceFactBlock,
  shotReferenceStoragePath,
  spokenLineInsertForReference,
  type ShotRefKind,
} from "../../../../../lib/shots/refs";
import {
  boundScenePlace,
  referenceSourceStatement,
  referenceSpanBlock,
  sceneNumberForShot,
} from "../../../../../lib/shots/scene-state";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const videoTypes = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const audioTypes = new Set(["audio/mpeg", "audio/wav", "audio/mp4", "audio/webm", "audio/ogg", "audio/x-wav"]);
const frameKinds = new Set<ShotRefKind>(["first_frame", "last_frame"]);
const extraKinds = new Set<ShotRefKind>(["image", "video", "audio"]);

function isKind(value: string): value is ShotRefKind {
  return frameKinds.has(value as ShotRefKind) || extraKinds.has(value as ShotRefKind);
}

function isFactKind(value: unknown): value is FactKind {
  return value === "motive" || value === "wardrobe" || value === "prop" || value === "event";
}

function accessError(error: unknown): { error: string } | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "unauthenticated") return { error: "You need to sign in." };
  if (error.code === "suspended") return { error: error.message };
  return { error: "You are not in an organization." };
}

function textField(facts: unknown, key: string): string {
  if (!facts || typeof facts !== "object") return "";
  const value = (facts as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function mapFact(row: Record<string, unknown>): Fact | null {
  const until = row.until_scene;
  if (
    typeof row.id !== "string" ||
    typeof row.episode_id !== "string" ||
    !isFactKind(row.kind) ||
    typeof row.subject !== "string" ||
    typeof row.statement !== "string" ||
    typeof row.still_true !== "boolean" ||
    typeof row.source_episode_id !== "string" ||
    typeof row.from_scene !== "string" ||
    (until !== null && typeof until !== "string")
  ) {
    return null;
  }
  return {
    id: row.id,
    episodeId: row.episode_id,
    kind: row.kind,
    subject: row.subject,
    statement: row.statement,
    stillTrue: row.still_true,
    sourceEpisodeId: row.source_episode_id,
    fromScene: row.from_scene,
    untilScene: until,
  };
}

async function removeStoredFile(path: string): Promise<void> {
  try {
    const admin = createAdminClient();
    await admin.storage.from("productions").remove([path]);
  } catch {
    return;
  }
}

export async function saveShotReference(formData: FormData): Promise<{ error: string | null }> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    const access = accessError(error);
    if (access) return access;
    throw error;
  }
  if (!member.organizationId) return { error: "You are not in an organization." };

  const shotId = parseEpisodeId(String(formData.get("shotId") ?? ""));
  const episodeId = parseEpisodeId(String(formData.get("episodeId") ?? ""));
  const projectId = parseEpisodeId(String(formData.get("projectId") ?? ""));
  const kindRaw = String(formData.get("kind") ?? "");
  const assetRaw = String(formData.get("assetFileId") ?? "").trim();
  const aspectRaw = String(formData.get("aspectRatio") ?? "").trim();
  const uploaded = formData.get("file");
  const file = uploaded instanceof File && uploaded.size > 0 ? uploaded : null;
  if (!shotId || !episodeId || !projectId || !isKind(kindRaw)) return { error: "You cannot change these." };
  const kind = kindRaw;
  if (spokenLineInsertForReference({ kind }) !== null) return { error: "You cannot change these." };

  const assetFileId = assetRaw === "" ? null : parseEpisodeId(assetRaw);
  if (assetRaw !== "" && !assetFileId) return { error: "You cannot change these." };

  const supabase = await createClient();
  const shot = await supabase
    .from("shots")
    .select("id, organization_id, episode_id, scene_asset_id, scene_number")
    .eq("id", shotId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const shotRow = shot.data as { id?: unknown; episode_id?: unknown } | null;
  if (shot.error || shotRow?.id !== shotId || shotRow.episode_id !== episodeId) {
    return { error: "You cannot change these." };
  }

  const episode = await supabase
    .from("episodes")
    .select("id, season_id, organization_id, script")
    .eq("id", episodeId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const episodeRow = episode.data as { season_id?: unknown } | null;
  if (episode.error || typeof episodeRow?.season_id !== "string") return { error: "You cannot change these." };

  const season = await supabase
    .from("seasons")
    .select("id, project_id, organization_id")
    .eq("id", episodeRow.season_id)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const seasonRow = season.data as { project_id?: unknown } | null;
  if (season.error || seasonRow?.project_id !== projectId) return { error: "You cannot change these." };

  const project = await supabase
    .from("projects")
    .select("id, aspect_ratio, organization_id")
    .eq("id", projectId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const projectRow = project.data as { aspect_ratio?: unknown } | null;
  if (project.error || !projectRow) return { error: "You cannot change these." };
  const projectAspect = projectRow.aspect_ratio === "16:9" || projectRow.aspect_ratio === "9:16" ? projectRow.aspect_ratio : "";

  let storedAssetFileId: string | null = null;
  let storagePath: string | null = null;
  let blocked = false;
  let blockReason: string | null = null;

  const useAsset = assetFileId !== null && (kind === "first_frame" || kind === "last_frame" || kind === "image");
  if (useAsset) {
    const fileRow = await supabase
      .from("asset_files")
      .select("id, asset_id, organization_id, role, approved")
      .eq("id", assetFileId)
      .eq("organization_id", member.organizationId)
      .maybeSingle();
    const chosen = fileRow.data as {
      id?: unknown;
      asset_id?: unknown;
      role?: unknown;
      approved?: unknown;
    } | null;
    if (
      fileRow.error ||
      !chosen ||
      chosen.id !== assetFileId ||
      typeof chosen.asset_id !== "string" ||
      typeof chosen.role !== "string" ||
      typeof chosen.approved !== "boolean" ||
      !approvedFrameFile({ approved: chosen.approved, role: chosen.role })
    ) {
      return { error: "You cannot change these." };
    }

    const asset = await supabase
      .from("assets")
      .select("id, name, kind, project_id, organization_id, facts, deleted_at")
      .eq("id", chosen.asset_id)
      .eq("organization_id", member.organizationId)
      .maybeSingle();
    const assetRow = asset.data as {
      id?: unknown;
      name?: unknown;
      kind?: unknown;
      project_id?: unknown;
      facts?: unknown;
      deleted_at?: unknown;
    } | null;
    if (
      asset.error ||
      !assetRow ||
      assetRow.id !== chosen.asset_id ||
      assetRow.project_id !== projectId ||
      assetRow.deleted_at !== null ||
      typeof assetRow.name !== "string"
    ) {
      return { error: "You cannot change these." };
    }

    const facts = await supabase
      .from("facts")
      .select("id, episode_id, kind, subject, statement, still_true, source_episode_id, from_scene, until_scene")
      .eq("episode_id", episodeId)
      .eq("organization_id", member.organizationId);
    if (facts.error) return { error: "You cannot change these." };
    const covering: Fact[] = [];
    if (Array.isArray(facts.data)) {
      for (const row of facts.data) {
        if (!row || typeof row !== "object") continue;
        const fact = mapFact(row as Record<string, unknown>);
        if (fact) covering.push(fact);
      }
    }
    const shotRecord = shot.data as { scene_asset_id?: unknown; scene_number?: unknown } | null;
    const script = (episode.data as { script?: unknown } | null)?.script;
    let sceneNumber: string | null = null;
    if (typeof script === "string" && typeof shotRecord?.scene_asset_id === "string") {
      const sceneAsset = await supabase
        .from("assets")
        .select("name, facts")
        .eq("id", shotRecord.scene_asset_id)
        .eq("organization_id", member.organizationId)
        .maybeSingle();
      const sceneRow = sceneAsset.data as { name?: unknown; facts?: unknown } | null;
      if (!sceneAsset.error && sceneRow && typeof sceneRow.name === "string") {
        const place = boundScenePlace({
          name: sceneRow.name,
          location: textField(sceneRow.facts, "location"),
          time: textField(sceneRow.facts, "time"),
        });
        sceneNumber = sceneNumberForShot({
          script,
          location: place.location,
          time: place.time,
          stored: typeof shotRecord.scene_number === "string" ? shotRecord.scene_number : null,
        });
      }
    }
    const sourceKind = assetRow.kind === "character" ? "wardrobe" : assetRow.kind === "prop" ? "prop" : null;
    const sourceStatement =
      sourceKind && sceneNumber ? referenceSourceStatement(covering, assetRow.name, sourceKind) : "";
    const spanBlock =
      sourceKind && sceneNumber
        ? referenceSpanBlock({
            statement: sourceStatement || textField(assetRow.facts, sourceKind === "wardrobe" ? "styling" : "description"),
            facts: covering,
            sceneNumber,
            subject: assetRow.name,
          })
        : { blocked: false, blockReason: null };
    const block = spanBlock.blocked
      ? spanBlock
      : referenceFactBlock({
          subject: assetRow.name,
          styling: textField(assetRow.facts, "styling"),
          description: textField(assetRow.facts, "description"),
          facts: covering,
          sceneNumber,
        });
    storedAssetFileId = assetFileId;
    blocked = block.blocked;
    blockReason = block.blockReason;
  } else if (file) {
    if (file.size > 20_000_000) return { error: "That reference could not be saved." };
    const expectsImage = kind === "first_frame" || kind === "last_frame" || kind === "image";
    if (expectsImage && !imageTypes.has(file.type)) return { error: "Choose an image." };
    if (kind === "video" && !videoTypes.has(file.type)) return { error: "Choose a video." };
    if (kind === "audio" && !audioTypes.has(file.type)) return { error: "Choose an audio clip." };
    if (kind === "first_frame" || kind === "last_frame") {
      const decision = frameUploadDecision({ aspectRatio: aspectRaw, projectAspectRatio: projectAspect });
      if (!decision.ok) return { error: decision.message };
    }
    storagePath = shotReferenceStoragePath({
      organizationId: member.organizationId,
      projectId,
      episodeId,
      shotId,
      fileId: crypto.randomUUID(),
    });
    try {
      const admin = createAdminClient();
      const uploadedFile = await admin.storage.from("productions").upload(storagePath, file, {
        contentType: file.type,
        upsert: false,
      });
      if (uploadedFile.error) return { error: "That reference could not be saved." };
    } catch {
      return { error: "That reference could not be saved." };
    }
  } else {
    return { error: "You cannot change these." };
  }

  const row = {
    shot_id: shotId,
    organization_id: member.organizationId,
    kind,
    asset_file_id: storedAssetFileId,
    storage_path: storagePath,
    blocked,
    block_reason: blockReason,
  };

  try {
    const admin = createAdminClient();
    if (kind === "first_frame" || kind === "last_frame") {
      const existing = await supabase
        .from("shot_refs")
        .select("id")
        .eq("shot_id", shotId)
        .eq("organization_id", member.organizationId)
        .eq("kind", kind)
        .maybeSingle();
      if (existing.error) {
        if (storagePath) await removeStoredFile(storagePath);
        return { error: "You cannot change these." };
      }
      const existingId = (existing.data as { id?: unknown } | null)?.id;
      const saved =
        typeof existingId === "string"
          ? await admin.from("shot_refs").update(row).eq("id", existingId).eq("organization_id", member.organizationId)
          : await admin.from("shot_refs").insert(row);
      if (saved.error) {
        if (storagePath) await removeStoredFile(storagePath);
        return { error: "You cannot change these." };
      }
    } else {
      const saved = await admin.from("shot_refs").insert(row);
      if (saved.error) {
        if (storagePath) await removeStoredFile(storagePath);
        return { error: "You cannot change these." };
      }
    }
  } catch {
    if (storagePath) await removeStoredFile(storagePath);
    return { error: "You cannot change these." };
  }

  revalidatePath(`/episodes/${episodeId}/shots`);
  return { error: null };
}
