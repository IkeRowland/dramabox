import { z } from "zod";
import { accessFailureMessage, ApiError, publicAccessCode, requireMember } from "../auth/require-member";
import { createClient } from "../supabase/server";

export const textValidationMessage = "Check the text and try again.";
export const missingFilmMessage = "That film could not be found.";
export const missingEpisodeMessage = "That episode could not be found.";

export function mergeApiError(
  status: 400 | 401 | 403 | 404 | 409,
  code: "unauthenticated" | "forbidden" | "validation" | "not_found",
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

export async function requireEpisodeMember(episodeId: string): Promise<{ organizationId: string } | Response> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      return mergeApiError(error.status, publicAccessCode(error), accessFailureMessage(error));
    }
    throw error;
  }
  if (!member.organizationId) {
    return mergeApiError(403, "forbidden", "You are not in an organization.");
  }
  if (!z.uuid().safeParse(episodeId).success) {
    return mergeApiError(404, "forbidden", missingEpisodeMessage);
  }

  const supabase = await createClient();
  const loaded = await supabase.from("episodes").select("id, organization_id").eq("id", episodeId).maybeSingle();
  const row = loaded.data as { id?: string; organization_id?: string } | null;
  if (loaded.error || !row || row.id !== episodeId || row.organization_id !== member.organizationId) {
    return mergeApiError(404, "forbidden", missingEpisodeMessage);
  }
  return { organizationId: member.organizationId };
}
