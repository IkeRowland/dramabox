"use server";

import { revalidatePath } from "next/cache";
import { ApiError, requireMember } from "../../../../../lib/auth/require-member";
import {
  mapUpdateProjectError,
  readProjectEdit,
} from "../../../../../lib/projects/update-project";
import { createClient } from "../../../../../lib/supabase/server";

export type UpdateProjectResult = { name: string; visualStyleId: string } | { message: string };

function fieldsFrom(formData: FormData): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("$ACTION_")) continue;
    input[key] = typeof value === "string" ? value : "";
  }
  return input;
}

export async function updateProject(
  _previous: UpdateProjectResult | null,
  formData: FormData,
): Promise<UpdateProjectResult> {
  try {
    await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        message:
          error.code === "unauthenticated"
            ? "You need to sign in."
            : error.code === "suspended"
              ? error.message
              : "You are not in an organization.",
      };
    }
    return { message: "That project could not be saved." };
  }

  const read = readProjectEdit(fieldsFrom(formData));
  if ("message" in read) return read;
  const edit = read.edit;

  const supabase = await createClient();
  const saved = await supabase.rpc("update_project", {
    project_id: edit.projectId,
    name: edit.name,
    visual_style_id: edit.visualStyleId,
  });
  if (saved.error) {
    return { message: mapUpdateProjectError(saved.error.message) ?? "That project could not be saved." };
  }

  revalidatePath(`/projects/${edit.projectId}`);
  revalidatePath("/projects");
  return { name: edit.name, visualStyleId: edit.visualStyleId };
}
