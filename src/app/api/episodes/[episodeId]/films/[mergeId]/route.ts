import { z } from "zod";
import {
  accessFailureMessage,
  ApiError,
  publicAccessCode,
  requireMember,
} from "../../../../../../lib/auth/require-member";
import { filmStoragePathForMember } from "../../../../../../lib/merge/access";
import { mergeApiError, missingEpisodeMessage, missingFilmMessage } from "../../../../../../lib/merge/http";
import { parseEpisodeId } from "../../../../../../lib/script/save-raw";
import { createAdminClient } from "../../../../../../lib/supabase/admin";
import { createClient } from "../../../../../../lib/supabase/server";

function wantsDownload(request: Request): boolean {
  return new URL(request.url).searchParams.get("download") === "1";
}

export async function GET(
  request: Request,
  context: { params: Promise<{ episodeId: string; mergeId: string }> },
): Promise<Response> {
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

  const { episodeId: episodeParam, mergeId } = await context.params;
  const episodeId = parseEpisodeId(episodeParam);
  if (!episodeId) return mergeApiError(404, "forbidden", missingEpisodeMessage);
  if (!z.uuid().safeParse(mergeId).success) return mergeApiError(404, "not_found", missingFilmMessage);

  const supabase = await createClient();
  const loaded = await supabase.from("episodes").select("id, organization_id").eq("id", episodeId).maybeSingle();
  const episode = loaded.data as { id?: string; organization_id?: string } | null;
  if (
    loaded.error ||
    !episode ||
    episode.id !== episodeId ||
    episode.organization_id !== member.organizationId
  ) {
    return mergeApiError(404, "forbidden", missingEpisodeMessage);
  }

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
    storage_path?: string | null;
  } | null;
  const storagePath =
    film.error || !row || row.id !== mergeId
      ? null
      : filmStoragePathForMember({
          memberOrganizationId: member.organizationId,
          filmOrganizationId: row.organization_id ?? "",
          episodeId,
          filmEpisodeId: row.episode_id ?? "",
          storagePath: row.storage_path,
        });
  if (!storagePath) return mergeApiError(404, "not_found", missingFilmMessage);

  const downloaded = await admin.storage.from("productions").download(storagePath);
  if (downloaded.error || !downloaded.data) return mergeApiError(404, "not_found", missingFilmMessage);

  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const headers = new Headers({
    "content-type": "video/mp4",
    "cache-control": "private, no-store",
  });
  if (wantsDownload(request)) {
    headers.set("content-disposition", 'attachment; filename="film.mp4"');
  }
  return new Response(bytes, { status: 200, headers });
}
