import { revalidatePath } from "next/cache";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../lib/auth/require-member";
import { readTargetSeconds } from "../../../../../lib/projects/episode-card";
import { assertGenerationAllowed } from "../../../../../lib/jobs/generation-allowed";
import { spawnSubmit } from "../../../../../lib/jobs/spawn-submit";
import {
  beatValidationMessage,
  mapBeatRpcError,
  parseBeatQuote,
  parseBeatWrite,
  readStoredBeats,
  type BeatHttpError,
  type StoredBeat,
} from "../../../../../lib/script/beats";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createClient } from "../../../../../lib/supabase/server";

function apiError(status: BeatHttpError["status"] | 400, code: BeatHttpError["code"], message: string): Response {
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

type Opened =
  | { ok: false; response: Response }
  | {
      ok: true;
      episodeId: string;
      organizationId: string;
      supabase: Awaited<ReturnType<typeof createClient>>;
    };

async function openEpisode(episodeParam: string): Promise<Opened> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return {
        ok: false,
        response: apiError(error.status, publicAccessCode(error), accessFailureMessage(error)),
      };
    }
    throw error;
  }

  if (!member.organizationId) {
    return { ok: false, response: apiError(403, "forbidden", "You are not in an organization.") };
  }

  const episodeId = parseEpisodeId(episodeParam);
  if (!episodeId) {
    return { ok: false, response: apiError(404, "forbidden", "That episode could not be found.") };
  }

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select("id, organization_id")
    .eq("id", episodeId)
    .maybeSingle();

  if (loaded.error || !loaded.data) {
    return { ok: false, response: apiError(404, "forbidden", "That episode could not be found.") };
  }

  const row = loaded.data as { id: string; organization_id: string };
  if (row.id !== episodeId || row.organization_id !== member.organizationId) {
    return { ok: false, response: apiError(404, "forbidden", "That episode could not be found.") };
  }

  return { ok: true, episodeId, organizationId: member.organizationId, supabase };
}

function readPlan(data: {
  target_seconds: unknown;
  beats_accepted_at: unknown;
  script: unknown;
}, beats: StoredBeat[]): {
  targetSeconds: number | null;
  beatsAcceptedAt: string | null;
  beats: StoredBeat[];
  script: string;
} | null {
  if (typeof data.script !== "string") return null;
  const accepted =
    typeof data.beats_accepted_at === "string" && data.beats_accepted_at.trim() !== ""
      ? data.beats_accepted_at
      : null;
  return {
    targetSeconds: readTargetSeconds(data.target_seconds),
    beatsAcceptedAt: accepted,
    beats,
    script: data.script,
  };
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ episodeId: string }> },
): Promise<Response> {
  const { episodeId: episodeParam } = await context.params;
  const opened = await openEpisode(episodeParam);
  if (!opened.ok) return opened.response;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError(400, "validation", beatValidationMessage);
  }

  const parsed = parseBeatWrite(payload);
  if (!parsed.ok) {
    return apiError(400, "validation", beatValidationMessage);
  }

  const before = await opened.supabase
    .from("episodes")
    .select("script")
    .eq("id", opened.episodeId)
    .maybeSingle();
  const scriptBefore = (before.data as { script?: unknown } | null)?.script;
  if (before.error || typeof scriptBefore !== "string") {
    return apiError(400, "validation", beatValidationMessage);
  }

  const saved =
    parsed.write.kind === "length"
      ? await opened.supabase.rpc("set_episode_target_seconds", {
          episode_id: opened.episodeId,
          target_seconds: parsed.write.targetSeconds,
        })
      : parsed.write.kind === "beats"
        ? await opened.supabase.rpc("save_episode_beats", {
            episode_id: opened.episodeId,
            bodies: parsed.write.beats,
          })
        : parsed.write.kind === "apply"
          ? await opened.supabase.rpc("apply_episode_beats", {
              episode_id: opened.episodeId,
              output_text: parsed.write.outputText,
            })
          : await opened.supabase.rpc("accept_episode_beats", {
              episode_id: opened.episodeId,
            });

  if (saved.error) {
    const mapped = mapBeatRpcError(saved.error.message);
    if (!mapped) {
      return apiError(400, "validation", beatValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  const fresh = await opened.supabase
    .from("episodes")
    .select("target_seconds, beats_accepted_at, script, seasons(project_id)")
    .eq("id", opened.episodeId)
    .maybeSingle();

  if (fresh.error || !fresh.data) {
    return apiError(400, "validation", beatValidationMessage);
  }

  const row = fresh.data as {
    target_seconds: unknown;
    beats_accepted_at: unknown;
    script: unknown;
    seasons: { project_id?: unknown } | { project_id?: unknown }[] | null;
  };
  if (row.script !== scriptBefore) {
    return apiError(400, "validation", beatValidationMessage);
  }

  const listed = await opened.supabase
    .from("episode_beats")
    .select("position, body")
    .eq("episode_id", opened.episodeId)
    .order("position", { ascending: true });

  if (listed.error) {
    return apiError(400, "validation", beatValidationMessage);
  }

  const beats = readStoredBeats(listed.data ?? []);
  if (!beats) {
    return apiError(400, "validation", beatValidationMessage);
  }

  const plan = readPlan(row, beats);
  if (!plan) {
    return apiError(400, "validation", beatValidationMessage);
  }

  revalidatePath(`/episodes/${opened.episodeId}/script`);
  revalidatePath(`/episodes/${opened.episodeId}/raw`);
  const season = Array.isArray(row.seasons) ? row.seasons[0] : row.seasons;
  if (season && typeof season.project_id === "string") {
    revalidatePath(`/projects/${season.project_id}`);
  }

  return Response.json(plan);
}

export async function POST(
  request: Request,
  context: { params: Promise<{ episodeId: string }> },
): Promise<Response> {
  const { episodeId: episodeParam } = await context.params;
  const opened = await openEpisode(episodeParam);
  if (!opened.ok) return opened.response;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return apiError(400, "validation", beatValidationMessage);
  }

  if (!parseBeatQuote(payload).ok) {
    return apiError(400, "validation", beatValidationMessage);
  }

  const allowed = await assertGenerationAllowed(opened.organizationId);
  if (!allowed.ok) {
    return apiError(409, "validation", allowed.message);
  }

  const started = await opened.supabase.rpc("enqueue_beats", { episode_id: opened.episodeId });
  if (started.error) {
    const mapped = mapBeatRpcError(started.error.message);
    if (!mapped) {
      return apiError(400, "validation", beatValidationMessage);
    }
    return apiError(mapped.status, mapped.code, mapped.message);
  }

  if (typeof started.data !== "string") {
    return apiError(400, "validation", beatValidationMessage);
  }

  await spawnSubmit(started.data, opened.organizationId);
  revalidatePath(`/episodes/${opened.episodeId}/script`);
  revalidatePath(`/episodes/${opened.episodeId}/raw`);
  return Response.json({ jobId: started.data }, { status: 202 });
}
