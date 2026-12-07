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
import {
  policyBlockedCode,
  policyOutsideShotMessage,
  shotOutsideContentPolicy,
} from "../../../../../lib/shots/policy";
import { loadShotSceneState } from "../../../../../lib/shots/scene-state-read";
import { acceptMotionBeforeFullShotMessage } from "../../../../../lib/shots/video";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

const validationMessage = "Check the text and try again.";
const missingShotMessage = "That shot could not be found.";
const missingVideoMessage = "That video could not be loaded.";
const concurrencyMessage = "Too many jobs are already running.";

const bodySchema = z.strictObject({
  confirm: z.literal(true),
});

type VideoError = {
  status: 400 | 401 | 403 | 404 | 409;
  code: "unauthenticated" | "forbidden" | "validation" | "concurrency_cap" | "policy_blocked";
  message: string;
};

function apiError(status: VideoError["status"], code: VideoError["code"], message: string): Response {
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

export async function GET(
  _request: Request,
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

  const { shotId: shotParam } = await context.params;
  const shotId = parseEpisodeId(shotParam);
  if (!shotId) {
    return apiError(404, "forbidden", missingVideoMessage);
  }

  try {
    const admin = createAdminClient();
    const take = await admin
      .from("takes")
      .select("organization_id, kind, main, failure_reason, storage_path")
      .eq("shot_id", shotId)
      .eq("organization_id", member.organizationId)
      .eq("kind", "video")
      .eq("main", true)
      .maybeSingle();
    const stored = take.data as {
      organization_id?: unknown;
      failure_reason?: unknown;
      storage_path?: unknown;
    } | null;
    if (
      take.error ||
      !stored ||
      stored.organization_id !== member.organizationId ||
      stored.failure_reason != null ||
      typeof stored.storage_path !== "string" ||
      stored.storage_path.trim() === ""
    ) {
      return apiError(404, "forbidden", missingVideoMessage);
    }

    const downloaded = await admin.storage.from("productions").download(stored.storage_path);
    if (downloaded.error || !downloaded.data) {
      return apiError(404, "forbidden", missingVideoMessage);
    }

    const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
    return new Response(bytes, {
      status: 200,
      headers: {
        "content-type": "video/mp4",
        "cache-control": "private, no-store",
      },
    });
  } catch {
    return apiError(404, "forbidden", missingVideoMessage);
  }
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
    .select("id, organization_id, status, description, atmosphere, prompt_override")
    .eq("id", shotId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const row = shot.data as {
    id?: unknown;
    organization_id?: unknown;
    status?: unknown;
    description?: unknown;
    atmosphere?: unknown;
    prompt_override?: unknown;
  } | null;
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
  const motions = await supabase
    .from("takes")
    .select("id")
    .eq("shot_id", shotId)
    .eq("organization_id", member.organizationId)
    .eq("kind", "motion")
    .eq("approved", true)
    .limit(1);
  if (stills.error || motions.error || !Array.isArray(stills.data) || !Array.isArray(motions.data)) {
    return apiError(400, "validation", validationMessage);
  }
  const readyStatus = row.status === "motion_accepted" || row.status === "picture_ready";
  if (!readyStatus || stills.data.length === 0 || motions.data.length === 0) {
    return apiError(409, "validation", acceptMotionBeforeFullShotMessage);
  }

  const allowed = await assertGenerationAllowed(member.organizationId);
  if (!allowed.ok) {
    return apiError(409, "validation", allowed.message);
  }

  const lines = await supabase
    .from("spoken_lines")
    .select("text")
    .eq("shot_id", shotId)
    .eq("organization_id", member.organizationId);
  if (lines.error || !Array.isArray(lines.data)) {
    return apiError(400, "validation", validationMessage);
  }
  const spoken = lines.data
    .map((line) => {
      if (!line || typeof line !== "object") return "";
      const text = (line as { text?: unknown }).text;
      return typeof text === "string" ? text : "";
    })
    .join("\n");
  const corpus = [row.description, row.atmosphere, row.prompt_override, spoken]
    .filter((part): part is string => typeof part === "string")
    .join("\n");
  if (shotOutsideContentPolicy(corpus)) {
    return apiError(409, policyBlockedCode, policyOutsideShotMessage);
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

  const started = await supabase.rpc("enqueue_shot_video", { shot_id: shotId });
  if (started.error) {
    const code = raisedCode(started.error.message);
    if (code === "motion_not_accepted") return apiError(409, "validation", acceptMotionBeforeFullShotMessage);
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
