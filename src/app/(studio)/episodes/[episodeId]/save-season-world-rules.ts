"use server";

import { revalidatePath } from "next/cache";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../lib/auth/require-member";
import { isLastEpisode } from "../../../../lib/studio/frame";
import {
  mapSeasonWorldRulesError,
  parseSeasonWorldRules,
} from "../../../../lib/studio/season-world-rules";
import { createClient } from "../../../../lib/supabase/server";

export type SeasonWorldRulesResult =
  | { worldRules: string }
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
): SeasonWorldRulesResult {
  return {
    error: {
      code,
      message,
      timestamp: new Date().toISOString(),
      requestId: crypto.randomUUID(),
    },
  };
}

function worldRulesFromRpc(data: unknown): string | null {
  if (typeof data === "string") {
    try {
      return worldRulesFromRpc(JSON.parse(data) as unknown);
    } catch {
      return null;
    }
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const worldRules = (data as { worldRules?: unknown }).worldRules;
  return typeof worldRules === "string" ? worldRules : null;
}

export async function saveSeasonWorldRules(input: unknown): Promise<SeasonWorldRulesResult> {
  try {
    let member: Awaited<ReturnType<typeof requireMember>>;
    try {
      member = await requireMember();
    } catch (error) {
      if (error instanceof ApiError) {
        return actionError(publicAccessCode(error), accessFailureMessage(error));
      }
      return actionError("validation", "Check the text and try again.");
    }

    const parsed = parseSeasonWorldRules(input);
    if (!parsed) {
      return actionError("validation", "Check the text and try again.");
    }

    const supabase = await createClient();
    const loaded = await supabase
      .from("episodes")
      .select("id, season_id, organization_id, position")
      .eq("id", parsed.episodeId)
      .maybeSingle();

    if (loaded.error || !loaded.data) {
      return actionError("validation", "That episode could not be found.");
    }

    const episode = loaded.data as {
      id: string;
      season_id: string;
      organization_id: string;
      position: number;
    };

    if (episode.organization_id !== member.organizationId || typeof episode.position !== "number") {
      return actionError("validation", "That episode could not be found.");
    }

    const maxRead = await supabase
      .from("episodes")
      .select("position")
      .eq("season_id", episode.season_id)
      .eq("organization_id", member.organizationId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (maxRead.error || !maxRead.data || typeof maxRead.data.position !== "number") {
      return actionError("validation", "That episode could not be found.");
    }

    if (!isLastEpisode(episode.position, maxRead.data.position)) {
      return actionError("validation", "Only the last episode can edit the story rules.");
    }

    const saved = await supabase.rpc("save_season_world_rules", {
      season_id: episode.season_id,
      world_rules: parsed.worldRules,
    });

    if (saved.error) {
      const mapped = mapSeasonWorldRulesError(saved.error.message);
      if (!mapped) {
        return actionError("validation", "Check the text and try again.");
      }
      return actionError(mapped.code, mapped.message);
    }

    const worldRules = worldRulesFromRpc(saved.data);
    if (worldRules === null) {
      return actionError("validation", "Check the text and try again.");
    }

    revalidatePath(`/episodes/${parsed.episodeId}/raw`);
    revalidatePath(`/episodes/${parsed.episodeId}/script`);
    revalidatePath(`/episodes/${parsed.episodeId}/assets`);
    revalidatePath(`/episodes/${parsed.episodeId}/shots`);
    revalidatePath(`/episodes/${parsed.episodeId}/merge`);
    return { worldRules };
  } catch (error) {
    if (error instanceof ApiError) {
      return actionError(publicAccessCode(error), accessFailureMessage(error));
    }
    return actionError("validation", "Check the text and try again.");
  }
}
