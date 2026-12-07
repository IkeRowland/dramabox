import { z } from "zod";
import { filmStoragePathForMember } from "../../../../../../../lib/merge/access";
import { captionsObjectPath } from "../../../../../../../lib/merge/plan";
import {
  mergeApiError,
  missingEpisodeMessage,
  missingFilmMessage,
  requireEpisodeMember,
} from "../../../../../../../lib/merge/http";
import { parseEpisodeId } from "../../../../../../../lib/script/save-raw";
import { createAdminClient } from "../../../../../../../lib/supabase/admin";

export async function GET(
  _request: Request,
  context: { params: Promise<{ episodeId: string; mergeId: string }> },
): Promise<Response> {
  const { episodeId: episodeParam, mergeId } = await context.params;
  const episodeId = parseEpisodeId(episodeParam);
  if (!episodeId) return mergeApiError(404, "forbidden", missingEpisodeMessage);

  const access = await requireEpisodeMember(episodeId);
  if (access instanceof Response) return access;
  if (!z.uuid().safeParse(mergeId).success) return mergeApiError(404, "not_found", missingFilmMessage);

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return mergeApiError(404, "not_found", missingFilmMessage);
  }

  const film = await admin
    .from("merges")
    .select("id, organization_id, episode_id, storage_path")
    .eq("id", mergeId)
    .maybeSingle();
  const row = film.data as {
    id?: string;
    organization_id?: string;
    episode_id?: string;
    storage_path?: string;
  } | null;
  const storagePath =
    film.error || !row || row.id !== mergeId
      ? null
      : filmStoragePathForMember({
          memberOrganizationId: access.organizationId,
          filmOrganizationId: row.organization_id ?? "",
          episodeId,
          filmEpisodeId: row.episode_id ?? "",
          storagePath: row.storage_path,
        });
  if (!storagePath) return mergeApiError(404, "not_found", missingFilmMessage);

  const downloaded = await admin.storage.from("productions").download(captionsObjectPath(storagePath));
  if (downloaded.error || !downloaded.data) return mergeApiError(404, "not_found", missingFilmMessage);

  const body = await downloaded.data.text();
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/vtt; charset=utf-8",
      "content-disposition": 'attachment; filename="captions.vtt"',
    },
  });
}
