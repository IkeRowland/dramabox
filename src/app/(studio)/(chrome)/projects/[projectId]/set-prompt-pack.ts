"use server";

import { revalidatePath } from "next/cache";
import { ApiError, requireMember } from "../../../../../lib/auth/require-member";
import {
  mapProjectPromptPackError,
  parseProjectPromptPack,
} from "../../../../../lib/projects/prompt-pack";
import { createClient } from "../../../../../lib/supabase/server";

export type SetProjectPromptPackResult =
  | { promptPackId: string | null }
  | { error: { message: string } };

function fieldsFrom(formData: FormData): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION_")) continue;
    input[key] = typeof value === "string" ? value : "";
  }
  return input;
}

function savedPackId(data: unknown, fallback: string | null): string | null {
  if (!data || typeof data !== "object" || !("promptPackId" in data)) return fallback;
  const value = (data as { promptPackId: unknown }).promptPackId;
  if (typeof value === "string" || value === null) return value;
  return fallback;
}

export async function setProjectPromptPack(
  _previous: SetProjectPromptPackResult | null,
  formData: FormData,
): Promise<SetProjectPromptPackResult> {
  try {
    await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        error: {
          message:
            error.code === "unauthenticated"
              ? "You need to sign in."
              : error.code === "suspended"
                ? error.message
                : "You are not in an organization.",
        },
      };
    }
    return { error: { message: "That choice could not be saved." } };
  }

  const parsed = parseProjectPromptPack(fieldsFrom(formData));
  if (!parsed) {
    return { error: { message: "That choice could not be saved." } };
  }

  const supabase = await createClient();
  const saved = await supabase.rpc("set_project_prompt_pack", {
    project_id: parsed.projectId,
    prompt_pack_id: parsed.promptPackId,
  });
  if (saved.error) {
    return {
      error: {
        message:
          mapProjectPromptPackError(saved.error.message) ?? "That choice could not be saved.",
      },
    };
  }

  revalidatePath(`/projects/${parsed.projectId}`);
  return { promptPackId: savedPackId(saved.data, parsed.promptPackId) };
}
