import { revalidatePath } from "next/cache";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import {
  buildAssetsValidationMessage,
  buildInFlightMessage,
  emptyLockedScriptMessage,
  parseBuildAssetsBody,
  runBuildAssets,
  scriptNotLockedMessage,
  type BuildAssetFile,
  type BuildAssetRecord,
} from "../../../../../lib/assets/build-assets";
import { missingFragmentMessage } from "../../../../../lib/assets/prompt-stale";
import type { ExtractKind } from "../../../../../lib/domain/job";
import { grokRequestFailedMessage } from "../../../../../lib/grok/client";
import { assertGenerationAllowed } from "../../../../../lib/jobs/generation-allowed";
import { openOrganizationGrokKey } from "../../../../../lib/organizations/grok-key";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

const buildsInFlight = new Set<string>();

function apiError(status: 400 | 401 | 403 | 404 | 409, code: "unauthenticated" | "forbidden" | "validation", message: string): Response {
  return Response.json(
    {
      error: {
        code,
        message,
        timestamp: new Date().toISOString(),
        requestId: crypto.randomUUID(),
      },
    },
    { status },
  );
}

function firstProjectId(value: unknown): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  const projectId = (row as { project_id?: unknown }).project_id;
  return typeof projectId === "string" ? projectId : null;
}

function styleFragment(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return "";
  const fragment = (row as { prompt_fragment?: unknown }).prompt_fragment;
  return typeof fragment === "string" ? fragment : "";
}

function stringFacts(value: unknown): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const facts: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") facts[key] = item;
  }
  return facts;
}

function isKind(value: unknown): value is ExtractKind {
  return value === "character" || value === "scene" || value === "prop";
}

function sceneSideColumn(asset: BuildAssetRecord): "interior" | "exterior" | null {
  if (asset.kind !== "scene") return null;
  if (asset.facts.side === "interior" || asset.facts.side === "exterior") return asset.facts.side;
  return null;
}

function sameFacts(left: Record<string, string>, right: Record<string, string>): boolean {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    if ((left[key] ?? "") !== (right[key] ?? "")) return false;
  }
  return true;
}

function changed(before: BuildAssetRecord, after: BuildAssetRecord): boolean {
  return (
    before.name !== after.name ||
    before.prompt !== after.prompt ||
    before.promptStale !== after.promptStale ||
    before.speechNote !== after.speechNote ||
    before.speechSample !== after.speechSample ||
    !sameFacts(before.facts, after.facts)
  );
}

async function persistBuild(
  organizationId: string,
  projectId: string,
  episodeId: string,
  before: readonly BuildAssetRecord[],
  after: readonly BuildAssetRecord[],
  touchedIds: readonly string[],
  unapproveStillIds: readonly string[],
): Promise<boolean> {
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return false;
  }
  const prior = new Map(before.map((asset) => [asset.id, asset]));
  for (const asset of after) {
    const earlier = prior.get(asset.id);
    const side = sceneSideColumn(asset);
    if (!earlier) {
      const row: Record<string, unknown> = {
        id: asset.id,
        project_id: projectId,
        organization_id: organizationId,
        kind: asset.kind,
        name: asset.name,
        facts: asset.facts,
        prompt: asset.prompt,
        prompt_stale: asset.promptStale,
        speech_note: asset.kind === "character" ? asset.speechNote : "",
        speech_sample: asset.kind === "character" ? asset.speechSample : "",
      };
      if (side) row.side = side;
      const inserted = await admin.from("assets").insert(row);
      if (inserted.error) return false;
      continue;
    }
    if (!changed(earlier, asset)) continue;
    const patch: Record<string, unknown> = {
      facts: asset.facts,
      prompt: asset.prompt,
      prompt_stale: asset.promptStale,
      speech_note: asset.kind === "character" ? asset.speechNote : "",
      speech_sample: asset.kind === "character" ? asset.speechSample : "",
    };
    if (side) patch.side = side;
    const updated = await admin
      .from("assets")
      .update(patch)
      .eq("id", asset.id)
      .eq("organization_id", organizationId)
      .eq("project_id", projectId);
    if (updated.error) return false;
  }
  for (const assetId of touchedIds) {
    const linked = await admin.from("episode_assets").insert({
      episode_id: episodeId,
      asset_id: assetId,
      organization_id: organizationId,
    });
    if (linked.error && linked.error.code !== "23505") return false;
  }
  if (unapproveStillIds.length > 0) {
    const cleared = await admin
      .from("asset_files")
      .update({ approved: false })
      .in("id", [...unapproveStillIds])
      .eq("organization_id", organizationId)
      .eq("role", "still");
    if (cleared.error) return false;
  }
  return true;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
): Promise<Response> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return apiError(error.status, publicAccessCode(error), accessFailureMessage(error));
    }
    throw error;
  }

  if (!member.organizationId) {
    return apiError(403, "forbidden", "You are not in an organization.");
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError(400, "validation", buildAssetsValidationMessage);
  }

  const parsed = parseBuildAssetsBody(payload);
  if (!parsed.ok) {
    return apiError(400, "validation", buildAssetsValidationMessage);
  }

  const { projectId: projectParam } = await context.params;
  const projectId = parseEpisodeId(projectParam);
  if (!projectId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const supabase = await createClient();
  const project = await supabase
    .from("projects")
    .select("id, organization_id, visual_styles(prompt_fragment)")
    .eq("id", projectId)
    .maybeSingle();

  if (project.error || !project.data) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const projectRow = project.data as { id: string; organization_id: string; visual_styles: unknown };
  if (projectRow.id !== projectId || projectRow.organization_id !== member.organizationId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const episode = await supabase
    .from("episodes")
    .select("id, organization_id, script, script_locked_at, seasons(project_id)")
    .eq("id", parsed.episodeId)
    .maybeSingle();

  if (episode.error || !episode.data) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const episodeRow = episode.data as {
    id: string;
    organization_id: string;
    script: unknown;
    script_locked_at: unknown;
    seasons: unknown;
  };
  if (
    episodeRow.id !== parsed.episodeId ||
    episodeRow.organization_id !== member.organizationId ||
    firstProjectId(episodeRow.seasons) !== projectId
  ) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  if (typeof episodeRow.script_locked_at !== "string" || episodeRow.script_locked_at === "") {
    return apiError(409, "validation", scriptNotLockedMessage);
  }

  const script = typeof episodeRow.script === "string" ? episodeRow.script : "";
  if (script.trim() === "") {
    return apiError(409, "validation", emptyLockedScriptMessage);
  }

  const fragment = styleFragment(projectRow.visual_styles);
  if (fragment.trim() === "") {
    return apiError(409, "validation", missingFragmentMessage);
  }

  const allowed = await assertGenerationAllowed(member.organizationId);
  if (!allowed.ok) {
    return apiError(409, "validation", allowed.message);
  }

  if (buildsInFlight.has(parsed.episodeId)) {
    return apiError(409, "validation", buildInFlightMessage);
  }
  buildsInFlight.add(parsed.episodeId);

  try {
    const opened = await openOrganizationGrokKey(member.organizationId);
    if (!opened.ok) {
      return apiError(409, "validation", grokRequestFailedMessage);
    }

    const listed = await supabase
      .from("assets")
      .select("id, kind, name, facts, prompt, prompt_stale, speech_note, speech_sample, deleted_at, trashed_at")
      .eq("project_id", projectId)
      .eq("organization_id", member.organizationId);
    if (listed.error || !Array.isArray(listed.data)) {
      return apiError(409, "validation", buildAssetsValidationMessage);
    }

    const existing: BuildAssetRecord[] = [];
    for (const row of listed.data) {
      if (!row || typeof row !== "object") return apiError(409, "validation", buildAssetsValidationMessage);
      const record = row as {
        id?: unknown;
        kind?: unknown;
        name?: unknown;
        facts?: unknown;
        prompt?: unknown;
        prompt_stale?: unknown;
        speech_note?: unknown;
        speech_sample?: unknown;
        deleted_at?: unknown;
        trashed_at?: unknown;
      };
      if (!isKind(record.kind) || typeof record.id !== "string" || typeof record.name !== "string") {
        return apiError(409, "validation", buildAssetsValidationMessage);
      }
      existing.push({
        id: record.id,
        kind: record.kind,
        name: record.name,
        facts: stringFacts(record.facts),
        prompt: typeof record.prompt === "string" ? record.prompt : "",
        promptStale: record.prompt_stale === true,
        speechNote: typeof record.speech_note === "string" ? record.speech_note : "",
        speechSample: typeof record.speech_sample === "string" ? record.speech_sample : "",
        deletedAt: typeof record.deleted_at === "string" ? record.deleted_at : null,
        trashedAt: typeof record.trashed_at === "string" ? record.trashed_at : null,
        files: [],
      });
    }

    if (existing.length > 0) {
      const files = await supabase
        .from("asset_files")
        .select("id, asset_id, role, approved, organization_id")
        .eq("organization_id", member.organizationId)
        .in(
          "asset_id",
          existing.map((asset) => asset.id),
        );
      if (files.error || !Array.isArray(files.data)) {
        return apiError(409, "validation", buildAssetsValidationMessage);
      }
      const byAsset = new Map<string, BuildAssetFile[]>();
      for (const row of files.data) {
        if (!row || typeof row !== "object") continue;
        const file = row as { id?: unknown; asset_id?: unknown; role?: unknown; approved?: unknown };
        if (typeof file.id !== "string" || typeof file.asset_id !== "string" || typeof file.role !== "string") continue;
        const list = byAsset.get(file.asset_id) ?? [];
        list.push({ id: file.id, role: file.role, approved: file.approved === true });
        byAsset.set(file.asset_id, list);
      }
      for (const asset of existing) asset.files = byAsset.get(asset.id) ?? [];
    }

    const built = await runBuildAssets(
      {
        script,
        kinds: parsed.kinds,
        existing,
        rebuild: parsed.rebuild,
        fragment,
        secret: opened.secret,
      },
      { fetchImpl: fetch },
    );
    if (!built.ok) {
      return apiError(409, "validation", built.message);
    }

    const saved = await persistBuild(
      member.organizationId,
      projectId,
      parsed.episodeId,
      existing,
      built.result.assets,
      built.result.touchedIds,
      built.result.unapproveStillIds,
    );
    if (!saved) {
      return apiError(409, "validation", grokRequestFailedMessage);
    }

    revalidatePath(`/episodes/${parsed.episodeId}/assets`);
    return Response.json({ ok: true });
  } finally {
    buildsInFlight.delete(parsed.episodeId);
  }
}
