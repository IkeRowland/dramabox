"use server";

import { revalidatePath } from "next/cache";
import { ApiError, requireMember } from "../auth/require-member";
import { parseEpisodeId } from "../script/save-raw";
import { createClient } from "../supabase/server";

export async function decideShotMotion(
  shotId: string,
  takeId: string,
  approved: boolean,
): Promise<{ error: string | null }> {
  const shot = parseEpisodeId(shotId);
  const take = parseEpisodeId(takeId);
  if (!shot || !take) return { error: "That shot could not be found." };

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
    .eq("id", shot)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const row = loaded.data as { id?: unknown; organization_id?: unknown; episode_id?: unknown } | null;
  if (loaded.error || !row || row.id !== shot || row.organization_id !== member.organizationId) {
    return { error: "That shot could not be found." };
  }
  if (typeof row.episode_id !== "string") return { error: "That shot could not be found." };

  const saved = await supabase.rpc("decide_shot_motion", {
    shot_id: shot,
    take_id: take,
    approved,
  });
  if (saved.error) return { error: "That motion test could not be updated." };

  revalidatePath(`/episodes/${row.episode_id}/shots`);
  return { error: null };
}
