"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError, requireMember } from "../../../../../lib/auth/require-member";
import { createClient } from "../../../../../lib/supabase/server";

const addEpisodeSchema = z.strictObject({
  seasonId: z.uuid(),
});

export type AddEpisodeResult =
  | { id: string }
  | {
      error: {
        code: "unauthenticated" | "forbidden" | "validation";
        message: string;
        timestamp: string;
        requestId: string;
      };
    };

function actionError(
  code: "unauthenticated" | "forbidden" | "validation",
  message: string,
): AddEpisodeResult {
  return {
    error: {
      code,
      message,
      timestamp: new Date().toISOString(),
      requestId: crypto.randomUUID(),
    },
  };
}

function raisedCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "");
}

function mapRpcError(error: { code?: string; message: string }): AddEpisodeResult {
  if (error.code === "23505") {
    return actionError("validation", "That episode could not be added. Try again.");
  }

  const code = raisedCode(error.message);
  if (code === "not_authenticated") {
    return actionError("unauthenticated", "You need to sign in.");
  }
  if (code === "forbidden") {
    return actionError("forbidden", "You are not in an organization.");
  }
  if (code === "season_not_found") {
    return actionError("validation", "That season could not be found.");
  }
  return actionError("validation", "That episode could not be added.");
}

function validationMessage(error: z.ZodError): string {
  if (error.issues.some((issue) => issue.code === "unrecognized_keys")) {
    return "The form included a field that is not allowed.";
  }
  return "That season could not be found.";
}

export async function addEpisode(
  projectId: string,
  input: unknown,
): Promise<AddEpisodeResult> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return actionError(
        error.code,
        error.code === "unauthenticated"
          ? "You need to sign in."
          : "You are not in an organization.",
      );
    }
    return actionError("validation", "That episode could not be added.");
  }

  const parsed = addEpisodeSchema.safeParse(input);
  if (!parsed.success) {
    return actionError("validation", validationMessage(parsed.error));
  }

  if (projectId.trim() === "") {
    return actionError("validation", "That season could not be found.");
  }

  const supabase = await createClient();
  const season = await supabase
    .from("seasons")
    .select("id, project_id, organization_id")
    .eq("id", parsed.data.seasonId)
    .maybeSingle();

  if (season.error || !season.data) {
    return actionError("validation", "That season could not be found.");
  }

  const row = season.data as {
    id: string;
    project_id: string;
    organization_id: string;
  };

  if (row.project_id !== projectId || row.organization_id !== member.organizationId) {
    return actionError("validation", "That season could not be found.");
  }

  const created = await supabase.rpc("add_episode", {
    season_id: parsed.data.seasonId,
  });

  if (created.error) {
    return mapRpcError(created.error);
  }

  if (typeof created.data !== "string" || created.data.length === 0) {
    return actionError("validation", "That episode could not be added.");
  }

  revalidatePath(`/projects/${projectId}`);
  return { id: created.data };
}
