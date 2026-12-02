"use server";

import { revalidatePath } from "next/cache";
import { ApiError, requireMember } from "../../../../lib/auth/require-member";
import {
  mapSeasonBoundaryError,
  parseSeasonBoundary,
} from "../../../../lib/studio/season-boundary";
import { isLastEpisode } from "../../../../lib/studio/frame";
import { createClient } from "../../../../lib/supabase/server";

export type SeasonBoundaryResult =
  | { boundary: string }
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
): SeasonBoundaryResult {
  return {
    error: {
      code,
      message,
      timestamp: new Date().toISOString(),
      requestId: crypto.randomUUID(),
    },
  };
}

function boundaryFromRpc(data: unknown): string | null {
  if (typeof data === "string") {
    try {
      return boundaryFromRpc(JSON.parse(data) as unknown);
    } catch {
      return null;
    }
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const boundary = (data as { boundary?: unknown }).boundary;
  return typeof boundary === "string" ? boundary : null;
}

export async function saveSeasonBoundary(input: unknown): Promise<SeasonBoundaryResult> {
  try {
    let member: Awaited<ReturnType<typeof requireMember>>;
    try {
      member = await requireMember();
    } catch (error) {
      if (error instanceof ApiError) {
        return actionError(
          error.code,
          error.code === "unauthenticated"
            ? "You need to sign in."
            : "You are not in an organization.",
        );
      }
      return actionError("validation", "Check the text and try again.");
    }

    const parsed = parseSeasonBoundary(input);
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
      return actionError("validation", "Only the last episode can edit the season ending.");
    }

    const saved = await supabase.rpc("save_season_boundary", {
      season_id: episode.season_id,
      boundary: parsed.boundary,
    });

    if (saved.error) {
      const mapped = mapSeasonBoundaryError(saved.error.message);
      if (!mapped) {
        return actionError("validation", "Check the text and try again.");
      }
      return actionError(mapped.code, mapped.message);
    }

    const boundary = boundaryFromRpc(saved.data);
    if (boundary === null) {
      return actionError("validation", "Check the text and try again.");
    }

    revalidatePath(`/episodes/${parsed.episodeId}/raw`);
    revalidatePath(`/episodes/${parsed.episodeId}/script`);
    revalidatePath(`/episodes/${parsed.episodeId}/assets`);
    revalidatePath(`/episodes/${parsed.episodeId}/shots`);
    revalidatePath(`/episodes/${parsed.episodeId}/merge`);
    return { boundary };
  } catch (error) {
    if (error instanceof ApiError) {
      return actionError(
        error.code,
        error.code === "unauthenticated"
          ? "You need to sign in."
          : "You are not in an organization.",
      );
    }
    return actionError("validation", "Check the text and try again.");
  }
}
