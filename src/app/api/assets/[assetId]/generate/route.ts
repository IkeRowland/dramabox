import { z } from "zod";
import { imageJobGate } from "../../../../../lib/assets/scene-state";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import { sceneNumberPattern } from "../../../../../lib/facts/span";
import { assertGenerationAllowed } from "../../../../../lib/jobs/generation-allowed";
import { spawnSubmit } from "../../../../../lib/jobs/spawn-submit";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createClient } from "../../../../../lib/supabase/server";

const validationMessage = "Check the text and try again.";
const missingAssetMessage = "That asset could not be found.";
const blankPromptMessage = "Build the still prompt first.";
const concurrencyMessage = "Too many jobs are already running.";

const bodySchema = z
  .strictObject({
    confirm: z.literal(true),
    sceneNumber: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.sceneNumber !== undefined && !sceneNumberPattern.test(value.sceneNumber)) {
      ctx.addIssue({ code: "custom", message: validationMessage });
    }
  });

type SheetError = {
  status: 400 | 401 | 403 | 404 | 409;
  code: "unauthenticated" | "forbidden" | "validation" | "concurrency_cap";
  message: string;
};

function apiError(status: SheetError["status"], code: SheetError["code"], message: string): Response {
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
  context: { params: Promise<{ assetId: string }> },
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

  const { assetId: assetParam } = await context.params;
  const assetId = parseEpisodeId(assetParam);
  if (!assetId) {
    return apiError(404, "forbidden", missingAssetMessage);
  }

  const supabase = await createClient();
  const asset = await supabase
    .from("assets")
    .select("id, organization_id, kind, prompt, prompt_stale, deleted_at, trashed_at")
    .eq("id", assetId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();

  const row = asset.data as {
    id?: unknown;
    organization_id?: unknown;
    kind?: unknown;
    prompt?: unknown;
    prompt_stale?: unknown;
    deleted_at?: unknown;
    trashed_at?: unknown;
  } | null;

  if (
    asset.error ||
    !row ||
    row.id !== assetId ||
    row.organization_id !== member.organizationId ||
    row.deleted_at !== null ||
    row.trashed_at !== null
  ) {
    return apiError(404, "forbidden", missingAssetMessage);
  }

  if (row.kind !== "character" && row.kind !== "scene" && row.kind !== "prop") {
    return apiError(404, "forbidden", missingAssetMessage);
  }

  if (row.kind === "scene" && (parsed.data.sceneNumber === undefined || !sceneNumberPattern.test(parsed.data.sceneNumber))) {
    return apiError(400, "validation", validationMessage);
  }

  const blanks = await supabase
    .from("asset_blanks")
    .select("field, status")
    .eq("asset_id", assetId)
    .eq("status", "open");
  if (blanks.error) {
    return apiError(400, "validation", validationMessage);
  }
  const gate = imageJobGate(
    (blanks.data ?? []).flatMap((blankRow) => {
      if (!blankRow || typeof blankRow !== "object") return [];
      const blank = blankRow as { field?: unknown; status?: unknown };
      if (typeof blank.field !== "string" || typeof blank.status !== "string") return [];
      return [{ field: blank.field, status: blank.status }];
    }),
  );
  if (gate.message) {
    return apiError(409, "validation", gate.message);
  }

  const prompt = typeof row.prompt === "string" ? row.prompt : "";
  if (row.prompt_stale === true || prompt.trim() === "") {
    return apiError(409, "validation", blankPromptMessage);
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

  const started = await supabase.rpc(
    row.kind === "character" ? "enqueue_character_sheet" : "enqueue_asset_still",
    { asset_id: assetId },
  );
  if (started.error) {
    const code = raisedCode(started.error.message);
    if (code === "blank_prompt") return apiError(409, "validation", blankPromptMessage);
    if (code === "concurrency_cap") return apiError(409, "concurrency_cap", concurrencyMessage);
    if (code === "asset_not_found" || code === "forbidden") return apiError(404, "forbidden", missingAssetMessage);
    if (code === "account_suspended") return apiError(403, "forbidden", accessFailureMessage(new ApiError("suspended", 403)));
    return apiError(400, "validation", validationMessage);
  }

  if (typeof started.data !== "string") {
    return apiError(400, "validation", validationMessage);
  }

  await spawnSubmit(started.data, member.organizationId);
  return Response.json({ jobId: started.data }, { status: 202 });
}
