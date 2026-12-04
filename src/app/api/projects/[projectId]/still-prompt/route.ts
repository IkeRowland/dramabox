import { revalidatePath } from "next/cache";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import {
  mapStillPromptRpcError,
  parseStillPromptBody,
  stillPromptValidationMessage,
  type StillPromptHttpError,
} from "../../../../../lib/jobs/still-prompt-http";
import { assertGenerationAllowed } from "../../../../../lib/jobs/generation-allowed";
import { spawnSubmit } from "../../../../../lib/jobs/spawn-submit";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createClient } from "../../../../../lib/supabase/server";

function apiError(
  status: StillPromptHttpError["status"],
  code: StillPromptHttpError["code"],
  message: string,
): Response {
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
    return apiError(400, "validation", stillPromptValidationMessage);
  }

  const parsed = parseStillPromptBody(payload);
  if (!parsed.ok) {
    return apiError(400, "validation", stillPromptValidationMessage);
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
    .eq("id", parsed.episodeId)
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
    episodeRow.id !== parsed.episodeId ||
    episodeRow.organization_id !== member.organizationId ||
    firstProjectId(episodeRow.seasons) !== projectId
  ) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const allowed = await assertGenerationAllowed(member.organizationId);
  if (!allowed.ok) {
    return apiError(409, "validation", allowed.message);
  }

  const started = await supabase.rpc("enqueue_still_prompt", {
    episode_id: parsed.episodeId,
    asset_id: parsed.assetId,
  });
  if (started.error) {
    const mapped = mapStillPromptRpcError(started.error.message);
    if (!mapped) {
      return apiError(400, "validation", stillPromptValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  if (typeof started.data !== "string") {
    return apiError(400, "validation", stillPromptValidationMessage);
  }

  await spawnSubmit(started.data, member.organizationId);
  revalidatePath(`/episodes/${parsed.episodeId}/assets`);
  return Response.json({ jobId: started.data }, { status: 202 });
}
