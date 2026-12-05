"use server";

import { revalidatePath } from "next/cache";
import { ApiError, requireMember } from "../../../../lib/auth/require-member";
import {
  describeAssetCopy,
  describePromptPackCopy,
  isAssetFileRole,
  isAssetKind,
  parseFavoriteCopy,
  parseFavoriteMark,
  type AssetCopy,
  type FavoriteMark,
  type SourceAsset,
  type SourceAssetFile,
} from "../../../../lib/assets/favorites";
import { createAdminClient } from "../../../../lib/supabase/admin";
import { createClient } from "../../../../lib/supabase/server";

export type FavoriteActionResult = { error: string | null };

const productionsBucket = "productions";

function memberFailure(error: unknown): FavoriteActionResult | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "unauthenticated") return { error: "You need to sign in." };
  if (error.code === "suspended") return { error: error.message };
  return { error: "You are not in an organization." };
}

function filesTableMissing(error: { code?: string; message?: string }): boolean {
  const message = error.message ?? "";
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    (/asset_files/i.test(message) && /does not exist|schema cache/i.test(message))
  );
}

async function requireCaller(): Promise<{ organizationId: string } | FavoriteActionResult> {
  try {
    const member = await requireMember();
    return { organizationId: member.organizationId };
  } catch (error) {
    const failure = memberFailure(error);
    if (failure) return failure;
    throw error;
  }
}

function refreshFavoriteSurfaces(projectId?: string) {
  revalidatePath("/projects");
  revalidatePath("/settings");
  revalidatePath("/episodes", "layout");
  if (projectId) revalidatePath(`/projects/${projectId}`);
}

export async function markFavorite(body: unknown): Promise<FavoriteActionResult> {
  const caller = await requireCaller();
  if ("error" in caller) return caller;
  const mark = parseFavoriteMark(body);
  if (!mark) return { error: "That favorite could not be saved." };

  const supabase = await createClient();
  const owned = await targetBelongsToOrganization(supabase, caller.organizationId, mark);
  if (!owned) {
    return {
      error:
        "assetId" in mark
          ? "That asset is not in this organization."
          : "That prompt pack is not in this organization.",
    };
  }

  const inserted = await supabase.from("favorites").insert(
    "assetId" in mark
      ? { organization_id: caller.organizationId, asset_id: mark.assetId }
      : { organization_id: caller.organizationId, prompt_pack_id: mark.promptPackId },
  );
  if (inserted.error) {
    if (inserted.error.code === "23505") {
      refreshFavoriteSurfaces();
      return { error: null };
    }
    return { error: "That favorite could not be saved." };
  }
  refreshFavoriteSurfaces();
  return { error: null };
}

export async function unmarkFavorite(body: unknown): Promise<FavoriteActionResult> {
  const caller = await requireCaller();
  if ("error" in caller) return caller;
  const mark = parseFavoriteMark(body);
  if (!mark) return { error: "That favorite could not be removed." };

  const supabase = await createClient();
  const removed =
    "assetId" in mark
      ? await supabase
          .from("favorites")
          .delete()
          .eq("organization_id", caller.organizationId)
          .eq("asset_id", mark.assetId)
      : await supabase
          .from("favorites")
          .delete()
          .eq("organization_id", caller.organizationId)
          .eq("prompt_pack_id", mark.promptPackId);
  if (removed.error) return { error: "That favorite could not be removed." };
  refreshFavoriteSurfaces();
  return { error: null };
}

type QueryClient = Awaited<ReturnType<typeof createClient>>;

async function targetBelongsToOrganization(
  supabase: QueryClient,
  organizationId: string,
  mark: FavoriteMark,
): Promise<boolean> {
  if ("assetId" in mark) {
    const asset = await supabase
      .from("assets")
      .select("id")
      .eq("id", mark.assetId)
      .eq("organization_id", organizationId)
      .is("deleted_at", null)
      .maybeSingle();
    return !asset.error && asset.data !== null;
  }
  const pack = await supabase
    .from("prompt_packs")
    .select("id")
    .eq("id", mark.promptPackId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  return !pack.error && pack.data !== null;
}

export async function copyFavorite(body: unknown): Promise<FavoriteActionResult> {
  const caller = await requireCaller();
  if ("error" in caller) return caller;
  const parsed = parseFavoriteCopy(body);
  if (!parsed) return { error: "That favorite could not be copied." };

  const supabase = await createClient();
  const project = await supabase
    .from("projects")
    .select("id, organization_id")
    .eq("id", parsed.projectId)
    .eq("organization_id", caller.organizationId)
    .maybeSingle();
  if (project.error || !project.data) return { error: "That project could not be found." };

  const favorite = await supabase
    .from("favorites")
    .select("id, organization_id, asset_id, prompt_pack_id")
    .eq("id", parsed.favoriteId)
    .eq("organization_id", caller.organizationId)
    .maybeSingle();
  if (favorite.error || !favorite.data) return { error: "That favorite could not be copied." };
  if (favorite.data.organization_id !== caller.organizationId) {
    return { error: "That favorite could not be copied." };
  }

  const assetId = typeof favorite.data.asset_id === "string" ? favorite.data.asset_id : null;
  const promptPackId = typeof favorite.data.prompt_pack_id === "string" ? favorite.data.prompt_pack_id : null;
  if ((assetId === null) === (promptPackId === null)) {
    return { error: "That favorite could not be copied." };
  }

  if (assetId) {
    return copyAssetFavorite(supabase, caller.organizationId, parsed.projectId, assetId);
  }
  return copyPromptPackFavorite(supabase, caller.organizationId, parsed.projectId, promptPackId as string);
}

async function copyAssetFavorite(
  supabase: QueryClient,
  organizationId: string,
  projectId: string,
  assetId: string,
): Promise<FavoriteActionResult> {
  const loaded = await supabase
    .from("assets")
    .select("id, organization_id, kind, name, facts, prompt, prompt_stale, sheet_approved_at, deleted_at")
    .eq("id", assetId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (loaded.error || !loaded.data) return { error: "That favorite could not be copied." };
  const row = loaded.data as {
    id?: unknown;
    organization_id?: unknown;
    kind?: unknown;
    name?: unknown;
    facts?: unknown;
    prompt?: unknown;
    prompt_stale?: unknown;
    sheet_approved_at?: unknown;
    deleted_at?: unknown;
  };
  if (row.organization_id !== organizationId || row.deleted_at != null) {
    return { error: "That favorite could not be copied." };
  }
  if (typeof row.kind !== "string" || !isAssetKind(row.kind) || typeof row.name !== "string") {
    return { error: "That favorite could not be copied." };
  }

  const files = await loadAssetFiles(supabase, organizationId, assetId);
  if (files === "error") return { error: "That favorite could not be copied." };

  const source: SourceAsset = {
    id: assetId,
    kind: row.kind,
    name: row.name,
    facts: factsRecord(row.facts),
    prompt: typeof row.prompt === "string" ? row.prompt : "",
    promptStale: row.prompt_stale === true,
    sheetApprovedAt: typeof row.sheet_approved_at === "string" ? row.sheet_approved_at : null,
    files,
  };
  const copy = describeAssetCopy(source, { organizationId, projectId }, () => crypto.randomUUID());
  return storeAssetCopy(copy);
}

function factsRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const facts: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) facts[key] = item;
  return facts;
}

async function loadAssetFiles(
  supabase: QueryClient,
  organizationId: string,
  assetId: string,
): Promise<SourceAssetFile[] | "error"> {
  const loaded = await supabase
    .from("asset_files")
    .select("id, role, storage_path, approved")
    .eq("asset_id", assetId)
    .eq("organization_id", organizationId);
  if (loaded.error) {
    if (filesTableMissing(loaded.error)) return [];
    return "error";
  }
  const files: SourceAssetFile[] = [];
  for (const row of loaded.data ?? []) {
    const file = row as { id?: unknown; role?: unknown; storage_path?: unknown; approved?: unknown };
    if (typeof file.id !== "string" || typeof file.role !== "string" || !isAssetFileRole(file.role)) {
      return "error";
    }
    if (typeof file.storage_path !== "string" || file.storage_path.trim() === "") return "error";
    files.push({
      id: file.id,
      role: file.role,
      storagePath: file.storage_path,
      approved: file.approved === true,
    });
  }
  return files;
}

async function storeAssetCopy(copy: AssetCopy): Promise<FavoriteActionResult> {
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { error: "That favorite could not be copied." };
  }

  const uploaded: string[] = [];
  for (const file of copy.files) {
    const downloaded = await admin.storage.from(productionsBucket).download(file.sourcePath);
    if (downloaded.error || !downloaded.data) {
      await removeUploaded(admin, uploaded);
      return { error: "That favorite could not be copied." };
    }
    const contentType = downloaded.data.type.trim();
    const stored = await admin.storage.from(productionsBucket).upload(file.storagePath, downloaded.data, {
      upsert: false,
      ...(contentType === "" ? {} : { contentType }),
    });
    if (stored.error) {
      await removeUploaded(admin, uploaded);
      return { error: "That favorite could not be copied." };
    }
    uploaded.push(file.storagePath);
  }

  const inserted = await admin.from("assets").insert({
    id: copy.id,
    project_id: copy.projectId,
    organization_id: copy.organizationId,
    kind: copy.kind,
    name: copy.name,
    facts: copy.facts,
    prompt: copy.prompt,
    prompt_stale: copy.promptStale,
    sheet_approved_at: copy.sheetApprovedAt,
  });
  if (inserted.error) {
    await removeUploaded(admin, uploaded);
    return { error: "That favorite could not be copied." };
  }

  if (copy.files.length > 0) {
    const filed = await admin.from("asset_files").insert(
      copy.files.map((file) => ({
        id: file.id,
        asset_id: copy.id,
        organization_id: copy.organizationId,
        role: file.role,
        storage_path: file.storagePath,
        approved: file.approved,
      })),
    );
    if (filed.error) {
      await admin.from("assets").delete().eq("id", copy.id).eq("organization_id", copy.organizationId);
      await removeUploaded(admin, uploaded);
      return { error: "That favorite could not be copied." };
    }
  }

  refreshFavoriteSurfaces(copy.projectId);
  return { error: null };
}

async function removeUploaded(admin: ReturnType<typeof createAdminClient>, paths: string[]) {
  if (paths.length === 0) return;
  await admin.storage.from(productionsBucket).remove(paths);
}

async function copyPromptPackFavorite(
  supabase: QueryClient,
  organizationId: string,
  projectId: string,
  promptPackId: string,
): Promise<FavoriteActionResult> {
  const loaded = await supabase
    .from("prompt_packs")
    .select("id, organization_id, name, body")
    .eq("id", promptPackId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (loaded.error || !loaded.data) return { error: "That favorite could not be copied." };
  const row = loaded.data as { id?: unknown; organization_id?: unknown; name?: unknown; body?: unknown };
  if (row.organization_id !== organizationId || typeof row.name !== "string" || typeof row.body !== "string") {
    return { error: "That favorite could not be copied." };
  }

  const copy = describePromptPackCopy(
    { id: promptPackId, name: row.name, body: row.body },
    organizationId,
    () => crypto.randomUUID(),
  );
  if (copy.id === copy.sourceId) return { error: "That favorite could not be copied." };

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { error: "That favorite could not be copied." };
  }

  const inserted = await admin.from("prompt_packs").insert({
    id: copy.id,
    organization_id: copy.organizationId,
    name: copy.name,
    body: copy.body,
  });
  if (inserted.error) return { error: "That favorite could not be copied." };

  const pointed = await supabase.rpc("set_project_prompt_pack", {
    project_id: projectId,
    prompt_pack_id: copy.id,
  });
  if (pointed.error) {
    await admin.from("prompt_packs").delete().eq("id", copy.id).eq("organization_id", organizationId);
    return { error: "That favorite could not be copied." };
  }

  refreshFavoriteSurfaces(projectId);
  return { error: null };
}
