"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError, requireMember } from "../../../../../lib/auth/require-member";
import { setEpisodeResolutionSchema } from "../../../../../lib/projects/episode-card";
import { createClient } from "../../../../../lib/supabase/server";

export type SetEpisodeResolutionResult =
  | { ok: true }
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
): SetEpisodeResolutionResult {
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

function mapRpcError(error: { code?: string; message: string }): SetEpisodeResolutionResult {
  const code = raisedCode(error.message);
  if (code === "not_authenticated") {
    return actionError("unauthenticated", "You need to sign in.");
  }
  if (code === "forbidden") {
    return actionError("forbidden", "You are not in an organization.");
  }
  if (code === "episode_not_found") {
    return actionError("validation", "That episode could not be found.");
  }
  if (code === "invalid_resolution") {
    return actionError("validation", "That resolution is not available.");
  }
  return actionError("validation", "That resolution could not be saved.");
}

function validationMessage(error: z.ZodError): string {
  if (error.issues.some((issue) => issue.code === "unrecognized_keys")) {
    return "The form included a field that is not allowed.";
  }
  if (error.issues.some((issue) => issue.path.includes("resolution"))) {
    return "That resolution is not available.";
  }
  return "That episode could not be found.";
}

function relatedProjectId(
  value: { project_id: string } | { project_id: string }[] | null,
): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row.project_id !== "string" || row.project_id.trim() === "") return null;
  return row.project_id;
}

export async function setEpisodeResolution(
  projectId: string,
  input: unknown,
): Promise<SetEpisodeResolutionResult> {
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
    return actionError("validation", "That resolution could not be saved.");
  }

  const parsed = setEpisodeResolutionSchema.safeParse(input);
  if (!parsed.success) {
    return actionError("validation", validationMessage(parsed.error));
  }

  if (projectId.trim() === "") {
    return actionError("validation", "That episode could not be found.");
  }

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select("id, organization_id, seasons(project_id)")
    .eq("id", parsed.data.episodeId)
    .maybeSingle();

  if (loaded.error || !loaded.data) {
    return actionError("validation", "That episode could not be found.");
  }

  const row = loaded.data as {
    id: string;
    organization_id: string;
    seasons: { project_id: string } | { project_id: string }[] | null;
  };

  if (
    row.organization_id !== member.organizationId ||
    relatedProjectId(row.seasons) !== projectId
  ) {
    return actionError("validation", "That episode could not be found.");
  }

  const updated = await supabase.rpc("set_episode_resolution", {
    episode_id: parsed.data.episodeId,
    resolution: parsed.data.resolution,
  });

  if (updated.error) {
    return mapRpcError(updated.error);
  }

  revalidatePath(`/projects/${projectId}`);
  return { ok: true };
}
