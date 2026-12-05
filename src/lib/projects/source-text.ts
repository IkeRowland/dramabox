export const maxProjectSourceCharacters = 400_000;

export const blankSourceMessage = "Paste an episode or upload a novel.";

export const noTextMessage = "This file has no text to read.";

export const tooLongMessage = "This novel is too long for one project. Split it into parts.";

export const sourceConfirmCopy =
  "Grok 4.7 will read this and write the scripts. xAI bills your Grok account.";

export function projectSourceMessage(sourceText: string): string | null {
  if (sourceText.trim() === "") return blankSourceMessage;
  if (sourceText.length > maxProjectSourceCharacters) return tooLongMessage;
  return null;
}

export async function gateSourceCreate(
  sourceText: string,
  deps: {
    assertAllowed: () => Promise<{ ok: true } | { ok: false; message: string }>;
    createProject: () => Promise<{ ok: true; id: string } | { ok: false; message: string }>;
  },
): Promise<{ ok: true; id: string } | { ok: false; status: 400 | 409; message: string }> {
  const problem = projectSourceMessage(sourceText);
  if (problem) return { ok: false, status: 400, message: problem };
  const allowed = await deps.assertAllowed();
  if (!allowed.ok) return { ok: false, status: 409, message: allowed.message };
  const created = await deps.createProject();
  if (!created.ok) return { ok: false, status: 400, message: created.message };
  return created;
}
