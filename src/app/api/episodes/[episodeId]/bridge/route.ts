import { revalidatePath } from "next/cache";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import {
  mapStoryboardRpcError,
  parseBridgeBody,
  parseDeleteBridgeBody,
  storyboardValidationMessage,
  type StoryboardHttpError,
} from "../../../../../lib/jobs/storyboard-http";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createClient } from "../../../../../lib/supabase/server";

function apiError(
  status: StoryboardHttpError["status"],
  code: StoryboardHttpError["code"],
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

async function memberContext(episodeParam: string): Promise<
  | { ok: true; episodeId: string; supabase: Awaited<ReturnType<typeof createClient>> }
  | { ok: false; response: Response }
> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return { ok: false, response: apiError(error.status, publicAccessCode(error), accessFailureMessage(error)) };
    }
    throw error;
  }

  if (!member.organizationId) {
    return { ok: false, response: apiError(403, "forbidden", "You are not in an organization.") };
  }

  const episodeId = parseEpisodeId(episodeParam);
  if (!episodeId) {
    return { ok: false, response: apiError(404, "forbidden", "That episode could not be found.") };
  }

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select("id, organization_id")
    .eq("id", episodeId)
    .maybeSingle();

  if (loaded.error || !loaded.data) {
    return { ok: false, response: apiError(404, "forbidden", "That episode could not be found.") };
  }

  const row = loaded.data as { id: string; organization_id: string };
  if (row.id !== episodeId || row.organization_id !== member.organizationId) {
    return { ok: false, response: apiError(404, "forbidden", "That episode could not be found.") };
  }

  return { ok: true, episodeId, supabase };
}

function mappedRpc(message: string): Response {
  const mapped = mapStoryboardRpcError(message);
  if (!mapped) return apiError(400, "validation", storyboardValidationMessage);
  return apiError(mapped.status, mapped.code, mapped.message);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ episodeId: string }> },
): Promise<Response> {
  const { episodeId: episodeParam } = await context.params;
  const ready = await memberContext(episodeParam);
  if (!ready.ok) return ready.response;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError(400, "validation", storyboardValidationMessage);
  }

  const parsed = parseBridgeBody(payload);
  if (!parsed.ok) return apiError(400, "validation", storyboardValidationMessage);

  const inserted = await ready.supabase.rpc("insert_bridge", {
    p_episode_id: ready.episodeId,
    p_after_shot_id: parsed.afterShotId,
  });
  if (inserted.error) return mappedRpc(inserted.error.message);
  if (typeof inserted.data !== "string") return apiError(400, "validation", storyboardValidationMessage);

  revalidatePath(`/episodes/${ready.episodeId}/shots`);
  return Response.json({ shotId: inserted.data }, { status: 201 });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ episodeId: string }> },
): Promise<Response> {
  const { episodeId: episodeParam } = await context.params;
  const ready = await memberContext(episodeParam);
  if (!ready.ok) return ready.response;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError(400, "validation", storyboardValidationMessage);
  }

  const parsed = parseDeleteBridgeBody(payload);
  if (!parsed.ok) return apiError(400, "validation", storyboardValidationMessage);

  const removed = await ready.supabase.rpc("delete_bridge", { p_shot_id: parsed.shotId });
  if (removed.error) return mappedRpc(removed.error.message);
  if (typeof removed.data !== "string") return apiError(400, "validation", storyboardValidationMessage);

  revalidatePath(`/episodes/${ready.episodeId}/shots`);
  return Response.json({ shotId: removed.data }, { status: 200 });
}
