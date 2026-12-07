import { z } from "zod";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import { assertGenerationAllowed } from "../../../../../lib/jobs/generation-allowed";
import { spawnSubmit } from "../../../../../lib/jobs/spawn-submit";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { approveStillBeforeMotionMessage } from "../../../../../lib/shots/motion";
import { loadShotSceneState } from "../../../../../lib/shots/scene-state-read";
import { createClient } from "../../../../../lib/supabase/server";

const validationMessage = "Check the text and try again.";
const missingShotMessage = "That shot could not be found.";
const concurrencyMessage = "Too many jobs are already running.";

const bodySchema = z.strictObject({
  confirm: z.literal(true),
});

type MotionError = {
  status: 400 | 401 | 403 | 404 | 409;
  code: "unauthenticated" | "forbidden" | "validation" | "concurrency_cap";
  message: string;
};

function apiError(status: MotionError["status"], code: MotionError["code"], message: string): Response {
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

function raisedCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export async function POST(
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
    return apiError(400, "validation", validationMessage);
  }

  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) {
    return apiError(400, "validation", validationMessage);
  }

  const { shotId: shotParam } = await context.params;
  const shotId = parseEpisodeId(shotParam);
  if (!shotId) {
    return apiError(404, "forbidden", missingShotMessage);
  }

  const supabase = await createClient();
  const shot = await supabase
    .from("shots")
    .select("id, organization_id, status")
    .eq("id", shotId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const row = shot.data as { id?: unknown; organization_id?: unknown; status?: unknown } | null;
  if (shot.error || !row || row.id !== shotId || row.organization_id !== member.organizationId || typeof row.status !== "string") {
    return apiError(404, "forbidden", missingShotMessage);
  }

  const stills = await supabase
    .from("takes")
    .select("id")
    .eq("shot_id", shotId)
    .eq("organization_id", member.organizationId)
    .eq("kind", "still")
    .eq("approved", true)
    .limit(1);
  if (stills.error || !Array.isArray(stills.data)) {
    return apiError(400, "validation", validationMessage);
  }
  if (row.status !== "still_approved" || stills.data.length === 0) {
    return apiError(409, "validation", approveStillBeforeMotionMessage);
  }

  const allowed = await assertGenerationAllowed(member.organizationId);
  if (!allowed.ok) {
    return apiError(409, "validation", allowed.message);
  }

  const organization = await supabase
    .from("organizations")
    .select("concurrency_cap")
    .eq("id", member.organizationId)
    .maybeSingle();
  const cap = (organization.data as { concurrency_cap?: unknown } | null)?.concurrency_cap;
  const running = await supabase
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", member.organizationId)
    .in("status", ["queued", "running"]);
  if (organization.error || running.error || typeof cap !== "number" || running.count === null) {
    return apiError(400, "validation", validationMessage);
  }
  if (running.count >= cap) {
    return apiError(409, "concurrency_cap", concurrencyMessage);
  }

  const sceneState = await loadShotSceneState(supabase, {
    organizationId: member.organizationId,
    shotId,
  });
  if (!sceneState.ok) return apiError(400, "validation", validationMessage);
  if (sceneState.state.blockReason) return apiError(409, "validation", sceneState.state.blockReason);

  const started = await supabase.rpc("enqueue_shot_motion", { shot_id: shotId });
  if (started.error) {
    const code = raisedCode(started.error.message);
    if (code === "still_not_approved") return apiError(409, "validation", approveStillBeforeMotionMessage);
    if (code === "concurrency_cap") return apiError(409, "concurrency_cap", concurrencyMessage);
    if (code === "shot_not_found" || code === "forbidden") return apiError(404, "forbidden", missingShotMessage);
    if (code === "account_suspended") return apiError(403, "forbidden", accessFailureMessage(new ApiError("suspended", 403)));
    return apiError(400, "validation", validationMessage);
  }

  if (typeof started.data !== "string") {
    return apiError(400, "validation", validationMessage);
  }

  await spawnSubmit(started.data, member.organizationId);
  return Response.json({ jobId: started.data }, { status: 202 });
}
