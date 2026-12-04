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
import { assertGenerationAllowed } from "../../../../../lib/jobs/generation-allowed";
import { spawnSubmit } from "../../../../../lib/jobs/spawn-submit";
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

export async function POST(
  _request: Request,
  context: { params: Promise<{ episodeId: string }> },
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

  const { episodeId: episodeParam } = await context.params;
  const episodeId = parseEpisodeId(episodeParam);
  if (!episodeId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select("id, organization_id")
    .eq("id", episodeId)
    .maybeSingle();

  if (loaded.error || !loaded.data) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const row = loaded.data as { id: string; organization_id: string };
  if (row.id !== episodeId || row.organization_id !== member.organizationId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const allowed = await assertGenerationAllowed(member.organizationId);
  if (!allowed.ok) {
    return apiError(409, "validation", allowed.message);
  }

  const started = await supabase.rpc("enqueue_storyboard", { episode_id: episodeId });
  if (started.error) {
    const mapped = mapStoryboardRpcError(started.error.message);
    if (!mapped) {
      return apiError(400, "validation", storyboardValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  if (typeof started.data !== "string") {
    return apiError(400, "validation", storyboardValidationMessage);
  }

  await spawnSubmit(started.data, member.organizationId);
  revalidatePath(`/episodes/${episodeId}/shots`);
  return Response.json({ jobId: started.data }, { status: 202 });
}
