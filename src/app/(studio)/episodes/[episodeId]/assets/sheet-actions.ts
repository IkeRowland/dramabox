"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError, requireMember, suspendedAccountCopy } from "../../../../../lib/auth/require-member";
import { libraryFieldMessage } from "../../../../../lib/assets/library-edit";
import { portraitFileName, sheetFileName, sheetStorageKey, stillFileName } from "../../../../../lib/assets/sheet";
import { sheetRequiredCopy } from "../../../../../lib/assets/production";
import { createClient } from "../../../../../lib/supabase/server";
import { createAdminClient } from "../../../../../lib/supabase/admin";

const imageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

const approveSchema = z.strictObject({
  projectId: z.uuid(),
  episodeId: z.uuid(),
  assetId: z.uuid(),
});

function fromAccess(error: unknown): { error: string } | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "unauthenticated") return { error: "You need to sign in." };
  if (error.code === "suspended") return { error: error.message };
  return { error: "You cannot change these." };
}

function raisedCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "");
}

function fromRpc(error: { message: string }): { error: string } {
  const code = raisedCode(error.message);
  if (code === "not_authenticated") return { error: "You need to sign in." };
  if (code === "account_suspended") return { error: suspendedAccountCopy };
  if (code === "sheet_required") return { error: sheetRequiredCopy };
  if (code === "invalid_asset") return { error: libraryFieldMessage };
  return { error: "You cannot change these." };
}

export async function uploadCharacterImage(formData: FormData): Promise<{ error: string | null }> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    const access = fromAccess(error);
    if (access) return access;
    throw error;
  }

  const assetId = String(formData.get("assetId") ?? "");
  const projectId = String(formData.get("projectId") ?? "");
  const episodeId = String(formData.get("episodeId") ?? "");
  const choice = String(formData.get("choice") ?? "");
  const file = formData.get("file");
  if (!z.uuid().safeParse(assetId).success || !z.uuid().safeParse(projectId).success) {
    return { error: "You cannot change these." };
  }
  if (choice !== "sheet" && choice !== "portrait") return { error: libraryFieldMessage };
  if (!(file instanceof File)) return { error: "Choose an image." };
  if (!imageTypes.has(file.type)) return { error: "Choose an image." };
  if (file.size <= 0 || file.size > 20_000_000) return { error: "That reference could not be saved." };

  const supabase = await createClient();
  const asset = await supabase
    .from("assets")
    .select("id, project_id, organization_id, kind, deleted_at, trashed_at")
    .eq("id", assetId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const row = asset.data as {
    id?: unknown;
    project_id?: unknown;
    kind?: unknown;
    deleted_at?: unknown;
    trashed_at?: unknown;
  } | null;
  if (
    asset.error ||
    !row ||
    row.id !== assetId ||
    row.project_id !== projectId ||
    row.kind !== "character" ||
    row.deleted_at !== null ||
    row.trashed_at !== null
  ) {
    return { error: "You cannot change these." };
  }

  const path = sheetStorageKey({
    organizationId: member.organizationId,
    projectId,
    episodeId: z.uuid().safeParse(episodeId).success ? episodeId : null,
    jobId: crypto.randomUUID(),
    fileName: choice === "portrait" ? portraitFileName : sheetFileName,
  });

  try {
    const admin = createAdminClient();
    const uploaded = await admin.storage.from("productions").upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploaded.error) return { error: "That reference could not be saved." };
  } catch {
    return { error: "That reference could not be saved." };
  }

  const saved = await supabase.rpc("save_character_sheet_upload", {
    asset_id: assetId,
    storage_path: path,
    choice,
  });
  if (saved.error) return fromRpc(saved.error);

  revalidatePath(`/projects/${projectId}`);
  if (z.uuid().safeParse(episodeId).success) revalidatePath(`/episodes/${episodeId}/assets`);
  return { error: null };
}

export async function approveCharacterSheet(input: {
  projectId: string;
  episodeId: string;
  assetId: string;
}): Promise<{ error: string | null }> {
  try {
    await requireMember();
  } catch (error) {
    const access = fromAccess(error);
    if (access) return access;
    throw error;
  }

  const envelope = approveSchema.safeParse(input);
  if (!envelope.success) return { error: libraryFieldMessage };

  const supabase = await createClient();
  const saved = await supabase.rpc("approve_character_sheet", { asset_id: envelope.data.assetId });
  if (saved.error) return fromRpc(saved.error);

  revalidatePath(`/projects/${envelope.data.projectId}`);
  revalidatePath(`/episodes/${envelope.data.episodeId}/assets`);
  return { error: null };
}

export async function uploadAssetStill(formData: FormData): Promise<{ error: string | null }> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    const access = fromAccess(error);
    if (access) return access;
    throw error;
  }

  const assetId = String(formData.get("assetId") ?? "");
  const projectId = String(formData.get("projectId") ?? "");
  const episodeId = String(formData.get("episodeId") ?? "");
  const file = formData.get("file");
  if (!z.uuid().safeParse(assetId).success || !z.uuid().safeParse(projectId).success) {
    return { error: "You cannot change these." };
  }
  if (!(file instanceof File)) return { error: "Choose an image." };
  if (!imageTypes.has(file.type)) return { error: "Choose an image." };
  if (file.size <= 0 || file.size > 20_000_000) return { error: "That reference could not be saved." };

  const supabase = await createClient();
  const asset = await supabase
    .from("assets")
    .select("id, project_id, organization_id, kind, deleted_at, trashed_at")
    .eq("id", assetId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  const row = asset.data as {
    id?: unknown;
    project_id?: unknown;
    kind?: unknown;
    deleted_at?: unknown;
    trashed_at?: unknown;
  } | null;
  if (
    asset.error ||
    !row ||
    row.id !== assetId ||
    row.project_id !== projectId ||
    (row.kind !== "scene" && row.kind !== "prop") ||
    row.deleted_at !== null ||
    row.trashed_at !== null
  ) {
    return { error: "You cannot change these." };
  }

  const path = sheetStorageKey({
    organizationId: member.organizationId,
    projectId,
    episodeId: z.uuid().safeParse(episodeId).success ? episodeId : null,
    jobId: crypto.randomUUID(),
    fileName: stillFileName,
  });

  try {
    const admin = createAdminClient();
    const uploaded = await admin.storage.from("productions").upload(path, file, {
      contentType: file.type,
      upsert: false,
    });
    if (uploaded.error) return { error: "That reference could not be saved." };
  } catch {
    return { error: "That reference could not be saved." };
  }

  const saved = await supabase.rpc("save_asset_still_upload", {
    asset_id: assetId,
    storage_path: path,
  });
  if (saved.error) return fromRpc(saved.error);

  revalidatePath(`/projects/${projectId}`);
  if (z.uuid().safeParse(episodeId).success) revalidatePath(`/episodes/${episodeId}/assets`);
  return { error: null };
}

export async function approveAssetStill(input: {
  projectId: string;
  episodeId: string;
  assetId: string;
}): Promise<{ error: string | null }> {
  try {
    await requireMember();
  } catch (error) {
    const access = fromAccess(error);
    if (access) return access;
    throw error;
  }

  const envelope = approveSchema.safeParse(input);
  if (!envelope.success) return { error: libraryFieldMessage };

  const supabase = await createClient();
  const saved = await supabase.rpc("approve_asset_still", { asset_id: envelope.data.assetId });
  if (saved.error) return fromRpc(saved.error);

  revalidatePath(`/projects/${envelope.data.projectId}`);
  revalidatePath(`/episodes/${envelope.data.episodeId}/assets`);
  return { error: null };
}
