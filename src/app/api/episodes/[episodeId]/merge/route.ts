import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import { loadMergeBoard } from "../../../../../lib/merge/load";
import { acceptMergeResponse, mergeValidationMessage, planMerge, selectedSpeechShots, storedMergeShotIds } from "../../../../../lib/merge/plan";
import { mergeSpeechBlock } from "../../../../../lib/shots/done";
import { runMergeJob } from "../../../../../lib/merge/run";
import { resolutionLabel } from "../../../../../lib/projects/episode-card";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

const bodySchema = z.strictObject({
  confirm: z.literal(true),
  shotIds: z.array(z.uuid()).min(1),
});

const suspendedOrganizationCopy = "This organization is suspended. New jobs and checkout are refused.";

function apiError(
  status: 400 | 401 | 403 | 404 | 409,
  code: "unauthenticated" | "forbidden" | "validation",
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

function first<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

function insertFailure(message: string): Response {
  if (message.includes("organization_suspended")) {
    return apiError(403, "forbidden", suspendedOrganizationCopy);
  }
  if (message.includes("account_suspended")) {
    return apiError(403, "forbidden", accessFailureMessage(new ApiError("suspended", 403)));
  }
  return apiError(400, "validation", mergeValidationMessage);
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
    return apiError(400, "validation", mergeValidationMessage);
  }

  const parsed = bodySchema.safeParse(payload);
  if (!parsed.success) return apiError(400, "validation", mergeValidationMessage);

  const { episodeId: episodeParam } = await context.params;
  const episodeId = parseEpisodeId(episodeParam);
  if (!episodeId) return apiError(404, "forbidden", "That episode could not be found.");

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select("id, organization_id, resolution, seasons(project_id, organization_id, projects(id, aspect_ratio, organization_id))")
    .eq("id", episodeId)
    .maybeSingle();
  if (loaded.error || !loaded.data) return apiError(404, "forbidden", "That episode could not be found.");

  const row = loaded.data as {
    id: string;
    organization_id: string;
    resolution: string;
    seasons:
      | {
          project_id: string;
          organization_id: string;
          projects:
            | { id: string; aspect_ratio: string; organization_id: string }
            | Array<{ id: string; aspect_ratio: string; organization_id: string }>
            | null;
        }
      | Array<{
          project_id: string;
          organization_id: string;
          projects:
            | { id: string; aspect_ratio: string; organization_id: string }
            | Array<{ id: string; aspect_ratio: string; organization_id: string }>
            | null;
        }>
      | null;
  };
  const season = first(row.seasons);
  const project = season ? first(season.projects) : null;
  if (
    row.id !== episodeId ||
    row.organization_id !== member.organizationId ||
    !season ||
    season.organization_id !== member.organizationId ||
    !project ||
    project.organization_id !== member.organizationId
  ) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const board = await loadMergeBoard(episodeId, member.organizationId);
  if (!board.readable) return apiError(400, "validation", mergeValidationMessage);

  const plan = planMerge(board.candidates, parsed.data.shotIds);
  if (!plan.ok) return apiError(plan.status, "validation", plan.message);

  const speechBlock = mergeSpeechBlock(selectedSpeechShots(plan.shotIds, board.doneShots));
  if (speechBlock !== null) return apiError(409, "validation", speechBlock);

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return apiError(400, "validation", mergeValidationMessage);
  }

  const inserted = await admin
    .from("jobs")
    .insert({
      organization_id: member.organizationId,
      episode_id: episodeId,
      stage: "merge",
      status: "queued",
      amount_usd: null,
      credit_charge: 0,
      output_text: storedMergeShotIds(plan.shotIds),
      balance_kind: "sandbox",
      provider_billed: false,
    })
    .select("id")
    .single();
  if (inserted.error || !inserted.data) {
    return insertFailure(inserted.error?.message ?? "");
  }
  const jobId = (inserted.data as { id?: unknown }).id;
  if (typeof jobId !== "string") return apiError(400, "validation", mergeValidationMessage);

  const accepted = acceptMergeResponse({
    jobId,
    run: () =>
      runMergeJob({
        organizationId: member.organizationId,
        projectId: project.id,
        episodeId,
        jobId,
        shotIds: plan.shotIds,
        resolution: resolutionLabel(row.resolution),
        aspect: project.aspect_ratio,
      }),
  });
  revalidatePath(`/episodes/${episodeId}/merge`);
  return Response.json(accepted.body, { status: accepted.status });
}
