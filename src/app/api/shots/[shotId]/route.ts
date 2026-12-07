import { revalidatePath } from "next/cache";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../lib/auth/require-member";
import {
  mapStoryboardRpcError,
  parseShotFieldBody,
  storyboardValidationMessage,
  type StoryboardHttpError,
} from "../../../../lib/jobs/storyboard-http";
import { parseEpisodeId } from "../../../../lib/script/save-raw";
import { applyEpisodeCoverage } from "../../../../lib/shots/apply-coverage";
import { applyEpisodeEyeline } from "../../../../lib/shots/apply-eyeline";
import { createAdminClient } from "../../../../lib/supabase/admin";
import { createClient } from "../../../../lib/supabase/server";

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

  const parsed = parseShotFieldBody(payload);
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

  const field = parsed.body;
  if (field.field === "shot_type" || field.field === "camera_angle") {
    const episode = await supabase
      .from("episodes")
      .select("id, script_locked_at")
      .eq("id", row.episode_id)
      .eq("organization_id", member.organizationId)
      .maybeSingle();
    const lockedAt = (episode.data as { script_locked_at?: unknown } | null)?.script_locked_at;
    if (episode.error || lockedAt == null) {
      return apiError(
        409,
        "script_unlocked",
        "The script is not locked. Storyboard breakdown comes after a locked script.",
      );
    }
    const admin = createAdminClient();
    const saved =
      field.field === "shot_type"
        ? await admin
            .from("shots")
            .update({ shot_type: field.shotType })
            .eq("id", shotId)
            .eq("organization_id", member.organizationId)
        : await admin
            .from("shots")
            .update({ camera_angle: field.cameraAngle })
            .eq("id", shotId)
            .eq("organization_id", member.organizationId);
    if (saved.error) return apiError(400, "validation", storyboardValidationMessage);
    try {
      await applyEpisodeCoverage(supabase, member.organizationId, row.episode_id);
      await applyEpisodeEyeline(supabase, member.organizationId, row.episode_id);
    } catch {
      // The field save already landed. The shot page applies the same gate on load.
    }
    revalidatePath(`/episodes/${row.episode_id}/shots`);
    return Response.json({ shotId }, { status: 200 });
  }

  const saved = await supabase.rpc("save_shot_fields", {
    shot_id: shotId,
    field: field.field,
    description: field.field === "description" ? field.description : null,
    atmosphere: field.field === "atmosphere" ? field.atmosphere : null,
    duration_ms: field.field === "duration" ? field.durationSeconds * 1000 : null,
    video_prompt: field.field === "video_prompt" ? field.videoPrompt : null,
  });
  if (saved.error) {
    const mapped = mapStoryboardRpcError(saved.error.message);
    if (!mapped) {
      return apiError(400, "validation", storyboardValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  if (typeof saved.data !== "string") {
    return apiError(400, "validation", storyboardValidationMessage);
  }

  if (field.field === "description") {
    try {
      await applyEpisodeCoverage(supabase, member.organizationId, row.episode_id);
      await applyEpisodeEyeline(supabase, member.organizationId, row.episode_id);
    } catch {
      // The description save already landed. The shot page applies the same gate on load.
    }
  }

  revalidatePath(`/episodes/${row.episode_id}/shots`);
  return Response.json({ shotId: saved.data }, { status: 200 });
}
