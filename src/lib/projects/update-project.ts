import { z } from "zod";

const updateProjectSchema = z.strictObject({
  projectId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  visualStyleId: z.uuid(),
});

const updateProjectErrors: Record<string, string> = {
  not_authenticated: "You need to sign in.",
  forbidden: "That visual style is not available.",
  project_not_found: "That project could not be found.",
  project_in_trash: "Restore this project before editing it.",
  blank_name: "Enter a project name.",
  name_too_long: "Use a project name of 120 characters or fewer.",
  style_not_ready: "That visual style is not ready.",
};

export type ProjectEdit = {
  projectId: string;
  name: string;
  visualStyleId: string;
};

export function parseProjectEdit(input: unknown): ProjectEdit | null {
  const parsed = updateProjectSchema.safeParse(input);
  if (!parsed.success) return null;
  return parsed.data;
}

export function readProjectEdit(input: unknown): { edit: ProjectEdit } | { message: string } {
  const parsed = updateProjectSchema.safeParse(input);
  if (!parsed.success) return { message: projectEditMessage(parsed.error) };
  return { edit: parsed.data };
}

export function projectEditMessage(error: z.ZodError): string {
  const fields = new Set(error.issues.map((issue) => String(issue.path[0])));
  if (fields.has("name")) {
    const tooLong = error.issues.some(
      (issue) => issue.path[0] === "name" && issue.code === "too_big",
    );
    return tooLong
      ? "Use a project name of 120 characters or fewer."
      : "Enter a project name.";
  }
  if (fields.has("visualStyleId")) return "Choose a visual style.";
  return "Check the project fields and try again.";
}

export function mapUpdateProjectError(message: string): string | null {
  const line = message.trim().split("\n")[0]?.trim().replace(/^ERROR:\s*/i, "") ?? "";
  return updateProjectErrors[line] ?? null;
}
