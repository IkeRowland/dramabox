import { revalidatePath } from "next/cache";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import { mergeApiError, missingEpisodeMessage, textValidationMessage } from "../../../../../lib/merge/http";
import { loadMergeBoard } from "../../../../../lib/merge/load";
import { markDoneBody, resolveMarkDone, type EpisodeWorkStatus } from "../../../../../lib/merge/mark-done";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

function readStatus(value: unknown): EpisodeWorkStatus | null {
  if (value === "draft" || value === "locked" || value === "done") return value;
  return null;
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
      return mergeApiError(error.status, publicAccessCode(error), accessFailureMessage(error));
    }
    throw error;
  }

  if (!member.organizationId) {
    return mergeApiError(403, "forbidden", "You are not in an organization.");
  }

  const { episodeId: episodeParam } = await context.params;
  const episodeId = parseEpisodeId(episodeParam);
  if (!episodeId) return mergeApiError(404, "forbidden", missingEpisodeMessage);

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select("id, organization_id, status, script_locked_at")
    .eq("id", episodeId)
    .maybeSingle();
  const episode = loaded.data as {
    id?: string;
    organization_id?: string;
    status?: unknown;
    script_locked_at?: string | null;
  } | null;
  const currentStatus = readStatus(episode?.status);
  if (
    loaded.error ||
    !episode ||
    episode.id !== episodeId ||
    episode.organization_id !== member.organizationId ||
    !currentStatus
  ) {
    return mergeApiError(404, "forbidden", missingEpisodeMessage);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return mergeApiError(400, "validation", textValidationMessage);
  }
  const parsed = markDoneBody.safeParse(payload);
  if (!parsed.success) return mergeApiError(400, "validation", textValidationMessage);

  const board = await loadMergeBoard(episodeId, member.organizationId);
  if (!board.readable) return mergeApiError(400, "validation", textValidationMessage);

  const decision = resolveMarkDone({
    done: parsed.data.done,
    currentStatus,
    scriptLockedAt: typeof episode.script_locked_at === "string" ? episode.script_locked_at : null,
    shots: board.doneShots,
  });
  if (!decision.changed) {
    return mergeApiError(409, "validation", decision.message);
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return mergeApiError(400, "validation", textValidationMessage);
  }

  const saved = await admin
    .from("episodes")
    .update({ status: decision.status })
    .eq("id", episodeId)
    .eq("organization_id", member.organizationId)
    .select("id, status")
    .maybeSingle();
  const savedStatus = readStatus((saved.data as { status?: unknown } | null)?.status);
  if (saved.error || savedStatus !== decision.status) {
    return mergeApiError(400, "validation", textValidationMessage);
  }

  revalidatePath(`/episodes/${episodeId}/merge`);
  revalidatePath("/projects", "layout");
  return Response.json({ status: savedStatus });
}
