import { revalidatePath } from "next/cache";
import {
  mapSiteRpcError,
  parseSiteBody,
  siteValidationMessage,
  type SiteHttpError,
} from "../../../../../lib/assets/site-http";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createClient } from "../../../../../lib/supabase/server";

function apiError(status: SiteHttpError["status"], code: SiteHttpError["code"], message: string): Response {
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
    return apiError(400, "validation", siteValidationMessage);
  }

  const parsed = parseSiteBody(payload);
  if (!parsed.ok) {
    return apiError(400, "validation", siteValidationMessage);
  }

  const { projectId: projectParam } = await context.params;
  const projectId = parseEpisodeId(projectParam);
  if (!projectId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const supabase = await createClient();
  const project = await supabase
    .from("projects")
    .select("id, organization_id")
    .eq("id", projectId)
    .maybeSingle();

  if (project.error || !project.data) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const projectRow = project.data as { id: string; organization_id: string };
  if (projectRow.id !== projectId || projectRow.organization_id !== member.organizationId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const episode = await supabase
    .from("episodes")
    .select("id, organization_id, seasons(project_id)")
    .eq("id", parsed.value.episodeId)
    .maybeSingle();

  if (episode.error || !episode.data) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const episodeRow = episode.data as {
    id: string;
    organization_id: string;
    seasons: unknown;
  };
  if (
    episodeRow.id !== parsed.value.episodeId ||
    episodeRow.organization_id !== member.organizationId ||
    firstProjectId(episodeRow.seasons) !== projectId
  ) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const saved = await supabase.rpc("save_scene_site", {
    project_id: projectId,
    episode_id: parsed.value.episodeId,
    asset_id: parsed.value.assetId,
    site_id: parsed.value.siteId,
    side: parsed.value.side,
    materials: parsed.value.materials,
    condition: parsed.value.condition,
  });

  if (saved.error) {
    const mapped = mapSiteRpcError(saved.error.message);
    if (!mapped) {
      return apiError(400, "validation", siteValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  if (typeof saved.data !== "string") {
    return apiError(400, "validation", siteValidationMessage);
  }

  revalidatePath(`/episodes/${parsed.value.episodeId}/assets`);
  return Response.json({ ok: true });
}
