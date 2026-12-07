import { revalidatePath } from "next/cache";
import { titleBodySchema } from "../../../../../lib/merge/captions";
import { mergeApiError, missingEpisodeMessage, requireEpisodeMember, textValidationMessage } from "../../../../../lib/merge/http";
import { parseEpisodeId } from "../../../../../lib/script/save-raw";
import { createAdminClient } from "../../../../../lib/supabase/admin";

export async function POST(
  request: Request,
  context: { params: Promise<{ episodeId: string }> },
): Promise<Response> {
  const { episodeId: episodeParam } = await context.params;
  const episodeId = parseEpisodeId(episodeParam);
  if (!episodeId) return mergeApiError(404, "forbidden", missingEpisodeMessage);

  const access = await requireEpisodeMember(episodeId);
  if (access instanceof Response) return access;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return mergeApiError(400, "validation", textValidationMessage);
  }

  const parsed = titleBodySchema.safeParse(payload);
  if (!parsed.success) return mergeApiError(400, "validation", textValidationMessage);

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return mergeApiError(400, "validation", textValidationMessage);
  }

  const inserted = await admin
    .from("merge_titles")
    .insert({
      organization_id: access.organizationId,
      episode_id: episodeId,
      text: parsed.data.text,
      start_ms: parsed.data.startMs,
      end_ms: parsed.data.endMs,
      placement: parsed.data.placement,
    })
    .select("id")
    .single();
  const id = (inserted.data as { id?: unknown } | null)?.id;
  if (inserted.error || typeof id !== "string") {
    return mergeApiError(400, "validation", textValidationMessage);
  }

  revalidatePath(`/episodes/${episodeId}/merge`);
  return Response.json({ id });
}
