const promptPackErrors: Record<string, string> = {
  blank_prompt_pack: "Enter a pack name.",
  blank_prompt_pack_body: "Enter the pack text.",
  duplicate_prompt_pack: "That pack name is already used.",
  not_owner: "You are not the owner.",
  forbidden: "You are not the owner.",
  not_authenticated: "You need to sign in.",
};

export function normalizePromptPack(
  name: string,
  body: string,
):
  | { ok: true; name: string; body: string }
  | { ok: false; code: "blank_prompt_pack" | "blank_prompt_pack_body" } {
  const trimmedName = name.trim();
  const trimmedBody = body.trim();
  if (trimmedName === "") return { ok: false, code: "blank_prompt_pack" };
  if (trimmedBody === "") return { ok: false, code: "blank_prompt_pack_body" };
  return { ok: true, name: trimmedName, body: trimmedBody };
}

export function mapPromptPackError(message: string): string | null {
  const line = message.trim().split("\n")[0]?.trim().replace(/^ERROR:\s*/i, "") ?? "";
  return promptPackErrors[line] ?? null;
}
