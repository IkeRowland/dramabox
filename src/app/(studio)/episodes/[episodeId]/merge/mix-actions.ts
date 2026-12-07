"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError, requireMember, suspendedAccountCopy } from "../../../../../lib/auth/require-member";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import { createClient } from "../../../../../lib/supabase/server";

const slots = ["music", "effects", "room"] as const;
const slotSchema = z.enum(slots);
const audioExtensions = new Set(["mp3", "wav", "m4a", "aac", "ogg", "flac", "webm", "mp4"]);
const maxBytes = 40_000_000;

export type MixSaveState = {
  error: string | null;
  saved: boolean;
};

const savedState: MixSaveState = { error: null, saved: true };

function fromAccess(error: unknown): MixSaveState | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "unauthenticated") return { error: "You need to sign in.", saved: false };
  if (error.code === "suspended") return { error: suspendedAccountCopy, saved: false };
  return { error: "You cannot change these.", saved: false };
}

function first<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

function isAudio(file: File): boolean {
  if (file.type.startsWith("video/") || file.type.startsWith("image/")) return false;
  if (file.type.startsWith("audio/")) return true;
  const extension = file.name.toLowerCase().split(".").pop() ?? "";
  return audioExtensions.has(extension);
}

function columnFor(slot: (typeof slots)[number]): "music_path" | "effects_path" | "room_path" {
  if (slot === "music") return "music_path";
  if (slot === "effects") return "effects_path";
  return "room_path";
}

export async function saveEpisodeMix(_previous: MixSaveState, formData: FormData): Promise<MixSaveState> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    const access = fromAccess(error);
    if (access) return access;
    throw error;
  }
  if (!member.organizationId) return { error: "You cannot change these.", saved: false };

  const episodeId = String(formData.get("episodeId") ?? "");
  const projectId = String(formData.get("projectId") ?? "");
  const slot = slotSchema.safeParse(String(formData.get("slot") ?? ""));
  const file = formData.get("file");
  if (!z.uuid().safeParse(episodeId).success || !z.uuid().safeParse(projectId).success || !slot.success) {
    return { error: "You cannot change these.", saved: false };
  }
  if (!(file instanceof File) || file.size <= 0 || !isAudio(file)) return { error: "Choose an audio file.", saved: false };
  if (file.size > maxBytes) return { error: "That audio could not be saved.", saved: false };

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select("id, organization_id, seasons(project_id, organization_id)")
    .eq("id", episodeId)
    .maybeSingle();
  const row = loaded.data as {
    id?: string;
    organization_id?: string;
    seasons:
      | { project_id?: string; organization_id?: string }
      | Array<{ project_id?: string; organization_id?: string }>
      | null;
  } | null;
  const season = row ? first(row.seasons) : null;
  if (
    loaded.error ||
    !row ||
    row.id !== episodeId ||
    row.organization_id !== member.organizationId ||
    !season ||
    season.organization_id !== member.organizationId ||
    season.project_id !== projectId
  ) {
    return { error: "You cannot change these.", saved: false };
  }

  const key = `${member.organizationId}/${projectId}/${episodeId}/mix/${slot.data}`;
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { error: "That audio could not be saved.", saved: false };
  }

  const uploaded = await admin.storage.from("productions").upload(key, file, {
    contentType: file.type.startsWith("audio/") ? file.type : "application/octet-stream",
    upsert: true,
  });
  if (uploaded.error) return { error: "That audio could not be saved.", saved: false };

  const column = columnFor(slot.data);
  const existing = await admin
    .from("episode_audio")
    .select("episode_id")
    .eq("episode_id", episodeId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  if (existing.error) return { error: "That audio could not be saved.", saved: false };

  if (existing.data) {
    const updated = await admin
      .from("episode_audio")
      .update({ [column]: key })
      .eq("episode_id", episodeId)
      .eq("organization_id", member.organizationId);
    if (updated.error) return { error: "That audio could not be saved.", saved: false };
  } else {
    const inserted = await admin.from("episode_audio").insert({
      episode_id: episodeId,
      organization_id: member.organizationId,
      music_path: slot.data === "music" ? key : null,
      effects_path: slot.data === "effects" ? key : null,
      room_path: slot.data === "room" ? key : null,
    });
    if (inserted.error) {
      const updated = await admin
        .from("episode_audio")
        .update({ [column]: key })
        .eq("episode_id", episodeId)
        .eq("organization_id", member.organizationId);
      if (updated.error) return { error: "That audio could not be saved.", saved: false };
    }
  }

  revalidatePath(`/episodes/${episodeId}/merge`);
  return savedState;
}
