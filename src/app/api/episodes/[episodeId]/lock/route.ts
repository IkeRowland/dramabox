import { revalidatePath } from "next/cache";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import {
  mapLockRpcError,
  missingSceneHeadingMessage,
  parseLockBody,
  scriptHasSceneHeading,
} from "../../../../../lib/script/lock-script";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createClient } from "../../../../../lib/supabase/server";

const lockValidationMessage = "Check the text and try again.";

function apiError(
  status: 400 | 401 | 403 | 404 | 409,
  code: "unauthenticated" | "forbidden" | "validation" | "script_unlocked",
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

function readLockResult(
  data: unknown,
): { scriptLockedAt: string | null; status: "draft" | "locked" | "done" } | null {
  if (typeof data === "string") return null;
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const record = data as { scriptLockedAt?: unknown; status?: unknown };
  if (!("scriptLockedAt" in record) || !("status" in record)) return null;
  if (record.scriptLockedAt !== null && typeof record.scriptLockedAt !== "string") return null;
  if (record.status !== "draft" && record.status !== "locked" && record.status !== "done") {
    return null;
  }
  return { scriptLockedAt: record.scriptLockedAt ?? null, status: record.status };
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
        publicAccessCode(error),
        accessFailureMessage(error),
      );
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

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError(400, "validation", lockValidationMessage);
  }

  const parsed = parseLockBody(payload);
  if (!parsed) {
    return apiError(400, "validation", lockValidationMessage);
  }

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select("id, organization_id, script")
    .eq("id", episodeId)
    .maybeSingle();

  if (loaded.error || !loaded.data) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const row = loaded.data as { id: string; organization_id: string; script: unknown };
  if (row.id !== episodeId || row.organization_id !== member.organizationId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  if (parsed.action === "lock") {
    const script = typeof row.script === "string" ? row.script : "";
    if (script.trim() !== "" && !scriptHasSceneHeading(script)) {
      return apiError(409, "validation", missingSceneHeadingMessage);
    }
  }

  const saved =
    parsed.action === "lock"
      ? await supabase.rpc("lock_episode_script", {
          episode_id: episodeId,
          confirm_repeat: parsed.confirmRepeat,
        })
      : await supabase.rpc("unlock_episode_script", {
          episode_id: episodeId,
          confirm_clear: parsed.confirmClear,
        });

  if (saved.error) {
    const mapped = mapLockRpcError(saved.error.message);
    if (!mapped) {
      return apiError(400, "validation", lockValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  const body = readLockResult(saved.data);
  if (!body) {
    return apiError(400, "validation", lockValidationMessage);
  }

  revalidatePath(`/episodes/${episodeId}/script`);
  revalidatePath(`/episodes/${episodeId}/assets`);
  revalidatePath(`/episodes/${episodeId}/shots`);

  return Response.json(body);
}
