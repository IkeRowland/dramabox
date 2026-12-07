"use server";

import { revalidatePath } from "next/cache";
import { ApiError, requireMember } from "../auth/require-member";
import { parseEpisodeId } from "../script/save-raw";
import { createAdminClient } from "../supabase/admin";
import { createClient } from "../supabase/server";

export async function overrideShotDirection(shotId: string): Promise<{ error: string | null }> {
  const id = parseEpisodeId(shotId);
  if (!id) return { error: "That episode could not be found." };

  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.code === "unauthenticated") return { error: "You need to sign in." };
      if (error.code === "suspended") return { error: error.message };
      return { error: "You are not in an organization." };
    }
    throw error;
  }
  if (!member.organizationId) return { error: "You are not in an organization." };

  const supabase = await createClient();
  const loaded = await supabase
    .from("shots")
    .select("id, organization_id, episode_id")
    .eq("id", id)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  if (loaded.error || !loaded.data) return { error: "That episode could not be found." };

  const row = loaded.data as { id: string; organization_id: string; episode_id: string };
  if (row.id !== id || row.organization_id !== member.organizationId) {
    return { error: "That episode could not be found." };
  }

  const episode = await supabase
    .from("episodes")
    .select("id, script_locked_at")
    .eq("id", row.episode_id)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const lockedAt = (episode.data as { script_locked_at?: unknown } | null)?.script_locked_at;
  if (episode.error || lockedAt == null) {
    return { error: "The script is not locked. Storyboard breakdown comes after a locked script." };
  }

  const admin = createAdminClient();
  const saved = await admin
    .from("shots")
    .update({ direction_override: true })
    .eq("id", id)
    .eq("organization_id", member.organizationId);
  if (saved.error) return { error: "You cannot change these." };

  revalidatePath(`/episodes/${row.episode_id}/shots`);
  return { error: null };
}
