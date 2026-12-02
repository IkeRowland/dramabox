import { revalidatePath } from "next/cache";
import { ApiError, requireMember } from "../../../../../lib/auth/require-member";
import {
  bannedWordReplacementNotice,
  type BannedWordPair,
} from "../../../../../lib/script/banned-words";
import {
  mapSaveRawRpcError,
  parseEpisodeId,
  parseSaveRawBody,
  saveRawRpcCode,
  saveRawValidationMessage,
} from "../../../../../lib/script/save-raw";
import { createClient } from "../../../../../lib/supabase/server";

function readScriptSave(
  data: unknown,
): { script: string; replacements: BannedWordPair[] } | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const record = data as { script?: unknown; replacements?: unknown };
  if (typeof record.script !== "string" || !Array.isArray(record.replacements)) return null;
  const replacements: BannedWordPair[] = [];
  for (const pair of record.replacements) {
    if (typeof pair !== "object" || pair === null || Array.isArray(pair)) return null;
    const row = pair as { word?: unknown; replacement?: unknown };
    if (typeof row.word !== "string" || typeof row.replacement !== "string") return null;
    replacements.push({ word: row.word, replacement: row.replacement });
  }
  return { script: record.script, replacements };
}

function apiError(
  status: 400 | 401 | 403 | 404 | 409,
  code: "unauthenticated" | "forbidden" | "validation",
  message: string,
): Response {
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

export async function PUT(
  request: Request,
  context: { params: Promise<{ episodeId: string }> },
): Promise<Response> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return apiError(
        error.status,
        error.code,
        error.code === "unauthenticated"
          ? "You need to sign in."
          : "You are not in an organization.",
      );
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
    return apiError(400, "validation", saveRawValidationMessage);
  }

  const parsed = parseSaveRawBody(payload);
  if (!parsed.ok) {
    return apiError(400, "validation", saveRawValidationMessage);
  }

  const { episodeId: episodeParam } = await context.params;
  const episodeId = parseEpisodeId(episodeParam);
  if (!episodeId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select("id, organization_id")
    .eq("id", episodeId)
    .maybeSingle();

  if (loaded.error || !loaded.data) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const row = loaded.data as { id: string; organization_id: string };
  if (row.id !== episodeId || row.organization_id !== member.organizationId) {
    return apiError(404, "forbidden", "That episode could not be found.");
  }

  const saved =
    "script" in parsed.body
      ? await supabase.rpc("save_episode_script", {
          episode_id: episodeId,
          script_text: parsed.body.script,
        })
      : "rawText" in parsed.body
        ? await supabase.rpc("save_episode_raw", {
            episode_id: episodeId,
            raw_text: parsed.body.rawText,
          })
        : await supabase.rpc("copy_raw_text_to_script", {
            episode_id: episodeId,
          });

  if (saved.error) {
    const code = saveRawRpcCode(saved.error.message);
    const mapped =
      !("script" in parsed.body) && code.startsWith("banned_word:")
        ? null
        : mapSaveRawRpcError(saved.error.message);
    if (!mapped) {
      return apiError(400, "validation", saveRawValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  let scriptSave: { script: string; replacements: BannedWordPair[] } | null = null;
  if ("script" in parsed.body) {
    scriptSave = readScriptSave(saved.data);
    if (!scriptSave) {
      return apiError(400, "validation", saveRawValidationMessage);
    }
  } else if (typeof saved.data !== "string") {
    return apiError(400, "validation", saveRawValidationMessage);
  }

  const fresh = await supabase
    .from("episodes")
    .select("raw_text, script")
    .eq("id", episodeId)
    .maybeSingle();

  if (fresh.error || !fresh.data) {
    return apiError(400, "validation", saveRawValidationMessage);
  }

  const text = fresh.data as { raw_text: string | null; script: string | null };
  if (typeof text.raw_text !== "string" || typeof text.script !== "string") {
    return apiError(400, "validation", saveRawValidationMessage);
  }

  if (scriptSave && text.script !== scriptSave.script) {
    return apiError(400, "validation", saveRawValidationMessage);
  }

  revalidatePath(`/episodes/${episodeId}/raw`);
  revalidatePath(`/episodes/${episodeId}/script`);

  if (scriptSave) {
    const notice = bannedWordReplacementNotice(scriptSave.replacements);
    if (typeof notice === "string") {
      return Response.json({ rawText: text.raw_text, script: text.script, notice });
    }
  }

  return Response.json({ rawText: text.raw_text, script: text.script });
}
