import { revalidatePath } from "next/cache";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import {
  mapStoryboardRpcError,
  storyboardValidationMessage,
  type StoryboardHttpError,
} from "../../../../../lib/jobs/storyboard-http";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { applyEpisodeEyeline } from "../../../../../lib/shots/apply-eyeline";
import { parseShotDirectionBody } from "../../../../../lib/shots/direction";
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

export async function PUT(
  request: Request,
  context: { params: Promise<{ shotId: string }> },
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
    return apiError(400, "validation", storyboardValidationMessage);
  }

  const parsed = parseShotDirectionBody(payload);
  if (!parsed.ok) {
    return apiError(400, "validation", storyboardValidationMessage);
  }

  const { shotId: shotParam } = await context.params;
  const shotId = parseEpisodeId(shotParam);
  if (!shotId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const supabase = await createClient();
  const loaded = await supabase
    .from("shots")
    .select("id, organization_id, episode_id")
    .eq("id", shotId)
    .maybeSingle();

  if (loaded.error || !loaded.data) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const row = loaded.data as { id: string; organization_id: string; episode_id: string };
  if (row.id !== shotId || row.organization_id !== member.organizationId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const saved = await supabase.rpc("save_shot_direction", {
    shot_id: shotId,
    camera_side: parsed.body.cameraSide,
    performers: parsed.body.performers,
    sound_cue: parsed.body.soundCue,
  });
  if (saved.error) {
    if (saved.error.message.includes("account_suspended")) {
      return apiError(403, "forbidden", accessFailureMessage(new ApiError("suspended", 403)));
    }
    const mapped = mapStoryboardRpcError(saved.error.message);
    if (!mapped) {
      return apiError(400, "validation", storyboardValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  if (typeof saved.data !== "string") {
    return apiError(400, "validation", storyboardValidationMessage);
  }

  try {
    await applyEpisodeEyeline(supabase, member.organizationId, row.episode_id);
  } catch {
    // The direction save already landed. The shot page applies the same gate on load.
  }

  revalidatePath(`/episodes/${row.episode_id}/shots`);
  return Response.json({ shotId: saved.data }, { status: 200 });
}
