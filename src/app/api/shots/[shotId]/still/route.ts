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
import { isCoverageReason, openOnTheRoom } from "../../../../../lib/shots/coverage";
import { isEyelineReason, sameWayReason } from "../../../../../lib/shots/direction";
import { loadShotSceneState } from "../../../../../lib/shots/scene-state-read";
import {
  draftShotStillMessage,
  sheetRequiredMessage,
  stillGate,
} from "../../../../../lib/shots/still";
import { createClient } from "../../../../../lib/supabase/server";

const validationMessage = "Check the text and try again.";
const missingShotMessage = "That shot could not be found.";
const concurrencyMessage = "Too many jobs are already running.";

const bodySchema = z.strictObject({
  confirm: z.literal(true),
});

type StillError = {
  status: 400 | 401 | 403 | 404 | 409;
  code: "unauthenticated" | "forbidden" | "validation" | "concurrency_cap" | "direction_blocked";
  message: string;
};

function apiError(status: StillError["status"], code: StillError["code"], message: string): Response {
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
    .select("id, organization_id, status, block_reason, direction_override, coverage_override, scene_asset_id")
    .eq("id", shotId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const row = shot.data as {
    id?: unknown;
    organization_id?: unknown;
    status?: unknown;
    block_reason?: unknown;
    direction_override?: unknown;
    coverage_override?: unknown;
    scene_asset_id?: unknown;
  } | null;
  if (
    shot.error ||
    !row ||
    row.id !== shotId ||
    row.organization_id !== member.organizationId ||
    typeof row.status !== "string" ||
    typeof row.direction_override !== "boolean" ||
    typeof row.coverage_override !== "boolean"
  ) {
    return apiError(404, "forbidden", missingShotMessage);
  }

  const performers = await supabase
    .from("shot_performers")
    .select("asset_id")
    .eq("shot_id", shotId)
    .eq("organization_id", member.organizationId);
  if (performers.error || !Array.isArray(performers.data)) {
    return apiError(400, "validation", validationMessage);
  }
  const performerIds = performers.data.flatMap((performer) => {
    const assetId = (performer as { asset_id?: unknown } | null)?.asset_id;
    return typeof assetId === "string" ? [assetId] : [];
  });

  const sheetApprovedAt: (string | null)[] = [];
  if (performerIds.length > 0) {
    const assets = await supabase
      .from("assets")
      .select("id, kind, sheet_approved_at, deleted_at, trashed_at")
      .eq("organization_id", member.organizationId)
      .in("id", performerIds);
    if (assets.error || !Array.isArray(assets.data)) {
      return apiError(400, "validation", validationMessage);
    }
    for (const asset of assets.data) {
      if (!asset || typeof asset !== "object") continue;
      const record = asset as {
        kind?: unknown;
        sheet_approved_at?: unknown;
        deleted_at?: unknown;
        trashed_at?: unknown;
      };
      if (record.kind !== "character" || record.deleted_at != null || record.trashed_at != null) continue;
      sheetApprovedAt.push(typeof record.sheet_approved_at === "string" ? record.sheet_approved_at : null);
    }
  }

  const sceneId = typeof row.scene_asset_id === "string" ? row.scene_asset_id : null;
  let sceneHasApprovedStill = false;
  if (sceneId) {
    const stills = await supabase
      .from("asset_files")
      .select("id")
      .eq("asset_id", sceneId)
      .eq("organization_id", member.organizationId)
      .eq("role", "still")
      .eq("approved", true)
      .limit(1);
    if (stills.error) return apiError(400, "validation", validationMessage);
    sceneHasApprovedStill = Array.isArray(stills.data) && stills.data.length > 0;
  }

  const blockReason = typeof row.block_reason === "string" ? row.block_reason : null;
  const gate = stillGate({
    status: row.status,
    blockReason,
    directionOverride: row.direction_override,
    coverageOverride: row.coverage_override,
    sheetApprovedAt,
    sceneHasApprovedStill,
  });
  if (!gate.ok) {
    return apiError(409, "validation", gate.message);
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

  const started = await supabase.rpc("enqueue_shot_still", { shot_id: shotId });
  if (started.error) {
    const code = raisedCode(started.error.message);
    if (code === "sheet_required") return apiError(409, "validation", sheetRequiredMessage);
    if (code === "shot_draft") return apiError(409, "validation", draftShotStillMessage);
    if (code === "coverage_blocked") {
      return apiError(409, "direction_blocked", isCoverageReason(blockReason) ? blockReason ?? openOnTheRoom : openOnTheRoom);
    }
    if (code === "direction_blocked") {
      const message = isEyelineReason(blockReason) || (blockReason && blockReason.trim() !== "") ? blockReason ?? sameWayReason : sameWayReason;
      return apiError(409, "direction_blocked", message);
    }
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
