"use server";

import { revalidatePath } from "next/cache";
import { ApiError, requireMember } from "../auth/require-member";
import { parseEpisodeId } from "../script/save-raw";
import { createClient } from "../supabase/server";

function raisedCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "").trim();
}

export async function makeShotVideoMain(shotId: string, takeId: string): Promise<{ error: string | null }> {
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

  const saved = await supabase.rpc("make_shot_video_main", {
    shot_id: shot,
    take_id: take,
  });
  if (saved.error) {
    const code = raisedCode(saved.error.message);
    if (code === "take_failed") return { error: "A failed take cannot become main." };
    return { error: "That take could not be made main." };
  }

  revalidatePath(`/episodes/${row.episode_id}/shots`);
  return { error: null };
}
