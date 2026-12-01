import { revalidatePath } from "next/cache";
import { ApiError, requireMember } from "../../../../../lib/auth/require-member";
import { spawnSubmit } from "../../../../../lib/jobs/spawn-submit";
import {
  mapRewriteRpcError,
  parseRewriteBody,
  rewriteValidationMessage,
  type RewriteHttpError,
} from "../../../../../lib/jobs/rewrite-http";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createClient } from "../../../../../lib/supabase/server";

function apiError(status: RewriteHttpError["status"] | 400, code: RewriteHttpError["code"], message: string): Response {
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
  request: Request,
  context: { params: Promise<{ episodeId: string }> },
): Promise<Response> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return apiError(
        error.status,
        error.code,
        error.code === "unauthenticated" ? "You need to sign in." : "You are not in an organization.",
      );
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
    return apiError(400, "validation", rewriteValidationMessage);
  }

  if (!parseRewriteBody(payload).ok) {
    return apiError(400, "validation", rewriteValidationMessage);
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

  const started = await supabase.rpc("enqueue_rewrite", { episode_id: episodeId });
  if (started.error) {
    const mapped = mapRewriteRpcError(started.error.message);
    if (!mapped) {
      return apiError(400, "validation", rewriteValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  if (typeof started.data !== "string") {
    return apiError(400, "validation", rewriteValidationMessage);
  }

  await spawnSubmit(started.data);
  revalidatePath(`/episodes/${episodeId}/script`);
  revalidatePath(`/episodes/${episodeId}/raw`);
  return Response.json({ jobId: started.data }, { status: 202 });
}
