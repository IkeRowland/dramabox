import { revalidatePath } from "next/cache";
import { captionBodySchema } from "../../../../../lib/merge/captions";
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

  const parsed = captionBodySchema.safeParse(payload);
  if (!parsed.success) return mergeApiError(400, "validation", textValidationMessage);

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return mergeApiError(400, "validation", textValidationMessage);
  }

  const line = await admin
    .from("spoken_lines")
    .select("id, shot_id, organization_id")
    .eq("id", parsed.data.lineId)
    .eq("organization_id", access.organizationId)
    .maybeSingle();
  const lineRow = line.data as { id?: string; shot_id?: string; organization_id?: string } | null;
  if (line.error || !lineRow || lineRow.id !== parsed.data.lineId || typeof lineRow.shot_id !== "string") {
    return mergeApiError(400, "validation", textValidationMessage);
  }

  const shot = await admin
    .from("shots")
    .select("id, episode_id, organization_id")
    .eq("id", lineRow.shot_id)
    .eq("episode_id", episodeId)
    .eq("organization_id", access.organizationId)
    .maybeSingle();
  const shotRow = shot.data as { id?: string; episode_id?: string; organization_id?: string } | null;
  if (shot.error || !shotRow || shotRow.episode_id !== episodeId || shotRow.organization_id !== access.organizationId) {
    return mergeApiError(400, "validation", textValidationMessage);
  }

  const saved = await admin.from("merge_captions").upsert(
    {
      organization_id: access.organizationId,
      episode_id: episodeId,
      line_id: parsed.data.lineId,
      text: parsed.data.text,
      placement: parsed.data.placement,
    },
    { onConflict: "episode_id,line_id" },
  );
  if (saved.error) return mergeApiError(400, "validation", textValidationMessage);

  revalidatePath(`/episodes/${episodeId}/merge`);
  return Response.json({ saved: true });
}
