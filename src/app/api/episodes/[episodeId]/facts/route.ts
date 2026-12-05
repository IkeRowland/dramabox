import { revalidatePath } from "next/cache";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import type { Fact } from "../../../../../lib/domain/fact";
import {
  factValidationMessage,
  mapFactJson,
  mapFactRow,
  mapSaveFactRpcError,
  parseFactBody,
} from "../../../../../lib/facts/save-fact";
import { markCoveredSceneStills } from "../../../../../lib/assets/mark-covered-scenes";
import { sortFacts } from "../../../../../lib/facts/rewrite-prompt";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createClient } from "../../../../../lib/supabase/server";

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

async function requireEpisode(episodeParam: string): Promise<
  | { ok: false; response: Response }
  | {
      ok: true;
      episodeId: string;
      organizationId: string;
      supabase: Awaited<ReturnType<typeof createClient>>;
    }
> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        ok: false,
        response: apiError(
          error.status,
          publicAccessCode(error),
          accessFailureMessage(error),
        ),
      };
    }
    throw error;
  }

  if (!member.organizationId) {
    return {
      ok: false,
      response: apiError(403, "forbidden", "You are not in an organization."),
    };
  }

  const episodeId = parseEpisodeId(episodeParam);
  if (!episodeId) {
    return {
      ok: false,
      response: apiError(404, "forbidden", "That episode could not be found."),
    };
  }

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select("id, organization_id")
    .eq("id", episodeId)
    .maybeSingle();

  if (loaded.error || !loaded.data) {
    return {
      ok: false,
      response: apiError(404, "forbidden", "That episode could not be found."),
    };
  }

  const row = loaded.data as { id: string; organization_id: string };
  if (row.id !== episodeId || row.organization_id !== member.organizationId) {
    return {
      ok: false,
      response: apiError(404, "forbidden", "That episode could not be found."),
    };
  }

  return { ok: true, episodeId, organizationId: member.organizationId, supabase };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ episodeId: string }> },
): Promise<Response> {
  const { episodeId: episodeParam } = await context.params;
  const opened = await requireEpisode(episodeParam);
  if (!opened.ok) return opened.response;

  const read = await opened.supabase
    .from("facts")
    .select(
      "id, episode_id, kind, subject, statement, still_true, source_episode_id, from_scene, until_scene",
    )
    .eq("episode_id", opened.episodeId)
    .eq("organization_id", opened.organizationId);

  if (read.error || !read.data) {
    return apiError(400, "validation", factValidationMessage);
  }

  const facts: Fact[] = [];
  for (const row of read.data) {
    const fact = mapFactRow(row);
    if (!fact) return apiError(400, "validation", factValidationMessage);
    facts.push(fact);
  }

  return Response.json({ facts: sortFacts(facts) });
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ episodeId: string }> },
): Promise<Response> {
  const { episodeId: episodeParam } = await context.params;
  const opened = await requireEpisode(episodeParam);
  if (!opened.ok) return opened.response;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError(400, "validation", factValidationMessage);
  }

  const parsed = parseFactBody(payload);
  if (!parsed) {
    return apiError(400, "validation", factValidationMessage);
  }

  const saved = await opened.supabase.rpc("save_episode_fact", {
    episode_id: opened.episodeId,
    fact_id: parsed.id ?? null,
    kind: parsed.kind,
    subject: parsed.subject,
    statement: parsed.statement,
    still_true: parsed.stillTrue,
    from_scene: parsed.fromScene ?? null,
    until_scene: parsed.untilScene === undefined ? null : parsed.untilScene,
  });

  if (saved.error) {
    const mapped = mapSaveFactRpcError(saved.error.message ?? "");
    if (!mapped) {
      return apiError(400, "validation", factValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  if (typeof saved.data === "string") {
    return apiError(400, "validation", factValidationMessage);
  }

  const fact = mapFactJson(saved.data);
  if (!fact) {
    return apiError(400, "validation", factValidationMessage);
  }

  await markCoveredSceneStills(opened.supabase, opened.organizationId, opened.episodeId, fact);
  revalidatePath(`/episodes/${opened.episodeId}/script`);
  revalidatePath(`/episodes/${opened.episodeId}/assets`);
  return Response.json({ fact });
}
