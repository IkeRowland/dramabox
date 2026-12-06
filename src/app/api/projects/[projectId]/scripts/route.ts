import { after } from "next/server";
import { z } from "zod";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import { assertGenerationAllowed } from "../../../../../lib/jobs/generation-allowed";
import { parseProjectScriptJob } from "../../../../../lib/script/project-script-job";
import { settleProjectScriptJob } from "../../../../../lib/script/run-project-scripts";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

export const maxDuration = 800;

const continueSchema = z.strictObject({
  jobId: z.uuid(),
});

function apiError(status: number, code: string, message: string): Response {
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
  context: { params: Promise<{ projectId: string }> },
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

  const { projectId } = await context.params;
  if (projectId.trim() === "") {
    return apiError(404, "forbidden", "That project could not be found.");
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError(400, "validation", "The request body could not be read.");
  }

  const parsed = continueSchema.safeParse(payload);
  if (!parsed.success) {
    return apiError(400, "validation", "The form included a field that is not allowed.");
  }

  const allowed = await assertGenerationAllowed(member.organizationId);
  if (!allowed.ok) return apiError(409, "validation", allowed.message);

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return apiError(400, "validation", "The script could not be read. Try again.");
  }

  const loaded = await admin
    .from("jobs")
    .select("id, organization_id, status, output_text")
    .eq("id", parsed.data.jobId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const row = loaded.data as { status?: unknown; output_text?: unknown } | null;
  const output = typeof row?.output_text === "string" ? row.output_text : null;
  const job = parseProjectScriptJob(output, projectId);
  if (loaded.error || !row || !job) {
    return apiError(404, "forbidden", "That project could not be found.");
  }

  if (row.status !== "failed") {
    return Response.json({ jobId: parsed.data.jobId }, { status: 202 });
  }

  const claimed = await admin
    .from("jobs")
    .update({ status: "running", failure_reason: null, updated_at: new Date().toISOString() })
    .eq("id", parsed.data.jobId)
    .eq("organization_id", member.organizationId)
    .eq("status", "failed")
    .select("id");
  if (claimed.error || !Array.isArray(claimed.data) || claimed.data.length === 0) {
    return Response.json({ jobId: parsed.data.jobId }, { status: 202 });
  }

  const supabase = await createClient();
  const organizationId = member.organizationId;
  const jobId = parsed.data.jobId;
  after(async () => {
    await settleProjectScriptJob({ jobId, projectId, organizationId, supabase });
  });
  return Response.json({ jobId }, { status: 202 });
}
