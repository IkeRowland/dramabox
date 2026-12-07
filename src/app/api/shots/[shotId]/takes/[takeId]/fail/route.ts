import { z } from "zod";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../../../lib/auth/require-member";
import { parseEpisodeId } from "../../../../../../../lib/script/save-raw";
import { createClient } from "../../../../../../../lib/supabase/server";

const validationMessage = "Check the text and try again.";
const missingShotMessage = "That shot could not be found.";
const missingTakeMessage = "That take could not be found.";

const takeFailureReasons = ["Broken hand", "Merged body", "Wardrobe mismatch"] as const;

const bodySchema = z.strictObject({
  reason: z.enum(takeFailureReasons),
});

type FailError = {
  status: 400 | 401 | 403 | 404;
  code: "unauthenticated" | "forbidden" | "validation";
  message: string;
};

function apiError(status: FailError["status"], code: FailError["code"], message: string): Response {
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
  context: { params: Promise<{ shotId: string; takeId: string }> },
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

  const { shotId: shotParam, takeId: takeParam } = await context.params;
  const shotId = parseEpisodeId(shotParam);
  const takeId = parseEpisodeId(takeParam);
  if (!shotId) {
    return apiError(404, "forbidden", missingShotMessage);
  }
  if (!takeId) {
    return apiError(404, "forbidden", missingTakeMessage);
  }

  const supabase = await createClient();
  const shot = await supabase
    .from("shots")
    .select("id, organization_id")
    .eq("id", shotId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const row = shot.data as { id?: unknown; organization_id?: unknown } | null;
  if (shot.error || !row || row.id !== shotId || row.organization_id !== member.organizationId) {
    return apiError(404, "forbidden", missingShotMessage);
  }

  const saved = await supabase.rpc("fail_shot_take", {
    shot_id: shotId,
    take_id: takeId,
    reason: parsed.data.reason,
  });
  if (saved.error) {
    const code = raisedCode(saved.error.message);
    if (code === "validation") return apiError(400, "validation", validationMessage);
    if (code === "take_not_found") return apiError(404, "forbidden", missingTakeMessage);
    if (code === "shot_not_found" || code === "forbidden") return apiError(404, "forbidden", missingShotMessage);
    if (code === "account_suspended") return apiError(403, "forbidden", accessFailureMessage(new ApiError("suspended", 403)));
    return apiError(400, "validation", validationMessage);
  }

  return Response.json({ takeId, failureReason: parsed.data.reason, main: false }, { status: 200 });
}
