import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import { assertGenerationAllowed } from "../../../../../lib/jobs/generation-allowed";
import { recoverPictureJob } from "../../../../../lib/jobs/grok-context";
import {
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
  context: { params: Promise<{ jobId: string }> },
): Promise<Response> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return apiError(
        error.status,
        publicAccessCode(error),
        accessFailureMessage(error),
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

  const { jobId: jobParam } = await context.params;
  const jobId = parseEpisodeId(jobParam);
  if (!jobId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const supabase = await createClient();
  const loaded = await supabase
    .from("jobs")
    .select("id, organization_id, stage, status, output_text, shot_id, episode_id")
    .eq("id", jobId)
    .maybeSingle();

  if (loaded.error || !loaded.data) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const row = loaded.data as {
    id: string;
    organization_id: string;
    stage: string;
    status: string;
    output_text: string | null;
    shot_id: string | null;
    episode_id: string | null;
  };
  if (row.id !== jobId || row.organization_id !== member.organizationId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const textStage =
    row.stage === "rewrite" ||
    row.stage === "extract" ||
    row.stage === "prompt" ||
    row.stage === "storyboard" ||
    row.stage === "beats";
  const pictureStage = row.stage === "still" || row.stage === "motion" || row.stage === "video";
  if ((!textStage && !pictureStage) || row.status !== "recoverable") {
    return apiError(409, "validation", "That job cannot be recovered.");
  }

  const allowed = await assertGenerationAllowed(member.organizationId);
  if (!allowed.ok) {
    return apiError(409, "validation", allowed.message);
  }

  if (pictureStage) {
    const copied = await recoverPictureJob({
      id: row.id,
      organizationId: row.organization_id,
      stage: row.stage,
      outputText: typeof row.output_text === "string" ? row.output_text : null,
      shotId: typeof row.shot_id === "string" ? row.shot_id : null,
      episodeId: typeof row.episode_id === "string" ? row.episode_id : null,
    });
    if (!copied) {
      return apiError(409, "validation", "That job cannot be recovered.");
    }
  }

  return Response.json({ jobId }, { status: 202 });
}
