import { z } from "zod";

const projectPromptPackSchema = z.strictObject({
  projectId: z.uuid(),
  promptPackId: z.union([z.uuid(), z.literal("")]),
});

const projectPromptPackErrors: Record<string, string> = {
  not_authenticated: "You need to sign in.",
  forbidden: "You are not in an organization.",
  project_not_found: "That project could not be found.",
  prompt_pack_not_found: "That prompt pack could not be found.",
};

export function parseProjectPromptPack(
  input: unknown,
): { projectId: string; promptPackId: string | null } | null {
  const parsed = projectPromptPackSchema.safeParse(input);
  if (!parsed.success) return null;
  return {
    projectId: parsed.data.projectId,
    promptPackId: parsed.data.promptPackId === "" ? null : parsed.data.promptPackId,
  };
}

export function mapProjectPromptPackError(message: string): string | null {
  const line = message.trim().split("\n")[0]?.trim().replace(/^ERROR:\s*/i, "") ?? "";
  return projectPromptPackErrors[line] ?? null;
}
