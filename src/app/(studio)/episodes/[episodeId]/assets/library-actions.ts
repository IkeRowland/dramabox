"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError, requireMember, suspendedAccountCopy } from "../../../../../lib/auth/require-member";
import {
  libraryFieldMessage,
  libraryNameBlock,
  parseLibraryDraft,
  activeNameMessage,
  projectNearNameMessage,
  trashedNameMessage,
  type HeldAssetName,
} from "../../../../../lib/assets/library-edit";
import { promptAfterEdit } from "../../../../../lib/assets/prompt-stale";
import type { ExtractKind } from "../../../../../lib/domain/job";
import { createClient } from "../../../../../lib/supabase/server";

const envelopeSchema = z.strictObject({
  projectId: z.uuid(),
  episodeId: z.uuid(),
  assetId: z.uuid().nullable(),
  fields: z.unknown(),
});

const promptEnvelopeSchema = z.strictObject({
  projectId: z.uuid(),
  episodeId: z.uuid(),
  assetId: z.uuid(),
  prompt: z.string(),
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
  if (code === "forbidden" || code === "episode_not_found") return { error: "You cannot change these." };
  if (code === "account_suspended") return { error: suspendedAccountCopy };
  if (code === "script_unlocked") return { error: "The script is not locked." };
  if (code === "name_trashed") return { error: trashedNameMessage };
  if (code === "name_taken") return { error: activeNameMessage };
  if (code === "name_near") return { error: projectNearNameMessage };
  if (code === "invalid_asset") return { error: libraryFieldMessage };
  return { error: "That action could not be completed." };
}

function isKind(value: unknown): value is ExtractKind {
  return value === "character" || value === "scene" || value === "prop";
}

function heldNames(rows: unknown): HeldAssetName[] | null {
  if (!Array.isArray(rows)) return null;
  const held: HeldAssetName[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") return null;
    const record = row as {
      id?: unknown;
      kind?: unknown;
      name?: unknown;
      trashed_at?: unknown;
      deleted_at?: unknown;
    };
    if (!isKind(record.kind) || typeof record.id !== "string" || typeof record.name !== "string") {
      return null;
    }
    held.push({
      id: record.id,
      kind: record.kind,
      name: record.name,
      trashedAt: typeof record.trashed_at === "string" ? record.trashed_at : null,
      deletedAt: typeof record.deleted_at === "string" ? record.deleted_at : null,
    });
  }
  return held;
}

export async function saveLibraryAsset(input: unknown): Promise<{ error: string | null }> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    const access = fromAccess(error);
    if (access) return access;
    throw error;
  }

  const envelope = envelopeSchema.safeParse(input);
  if (!envelope.success) return { error: libraryFieldMessage };
  const parsed = parseLibraryDraft(envelope.data.fields);
  if ("error" in parsed) return parsed;

  const supabase = await createClient();
  const existing = await supabase
    .from("assets")
    .select("id, kind, name, trashed_at, deleted_at")
    .eq("project_id", envelope.data.projectId)
    .eq("organization_id", member.organizationId);
  if (existing.error) return { error: "That action could not be completed." };
  const held = heldNames(existing.data);
  if (!held) return { error: "That action could not be completed." };
  const block = libraryNameBlock(parsed.draft.kind, parsed.draft.name, held, envelope.data.assetId);
  if (block) return { error: block };

  const saved = await supabase.rpc("save_library_asset", {
    project_id: envelope.data.projectId,
    episode_id: envelope.data.episodeId,
    asset_id: envelope.data.assetId,
    kind: parsed.draft.kind,
    name: parsed.draft.name,
    facts: parsed.draft.facts,
  });
  if (saved.error) return fromRpc(saved.error);

  revalidatePath(`/projects/${envelope.data.projectId}`);
  revalidatePath(`/episodes/${envelope.data.episodeId}/assets`);
  return { error: null };
}

const linkSchema = z.strictObject({
  projectId: z.uuid(),
  episodeId: z.uuid(),
  assetId: z.uuid(),
});

async function changeEpisodeLink(
  input: unknown,
  fn: "keep_episode_asset" | "unbind_episode_asset",
): Promise<{ error: string | null }> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    const access = fromAccess(error);
    if (access) return access;
    throw error;
  }

  const envelope = linkSchema.safeParse(input);
  if (!envelope.success) return { error: libraryFieldMessage };
  if (member.organizationId === "") return { error: "You cannot change these." };

  const supabase = await createClient();
  const saved = await supabase.rpc(fn, {
    project_id: envelope.data.projectId,
    episode_id: envelope.data.episodeId,
    asset_id: envelope.data.assetId,
  });
  if (saved.error) return fromRpc(saved.error);

  revalidatePath(`/projects/${envelope.data.projectId}`);
  revalidatePath(`/episodes/${envelope.data.episodeId}/assets`);
  return { error: null };
}

export async function keepEpisodeAsset(input: unknown): Promise<{ error: string | null }> {
  return changeEpisodeLink(input, "keep_episode_asset");
}

export async function removeEpisodeAsset(input: unknown): Promise<{ error: string | null }> {
  return changeEpisodeLink(input, "unbind_episode_asset");
}

function styleFragment(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return "";
  const fragment = (row as { prompt_fragment?: unknown }).prompt_fragment;
  return typeof fragment === "string" ? fragment : "";
}

export async function saveAssetPrompt(input: unknown): Promise<{ error: string | null }> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    const access = fromAccess(error);
    if (access) return access;
    throw error;
  }

  const envelope = promptEnvelopeSchema.safeParse(input);
  if (!envelope.success) return { error: libraryFieldMessage };

  const supabase = await createClient();
  const project = await supabase
    .from("projects")
    .select("visual_styles(prompt_fragment)")
    .eq("id", envelope.data.projectId)
    .eq("organization_id", member.organizationId)
    .maybeSingle();
  if (project.error) return { error: "That action could not be completed." };
  if (!project.data) return { error: "You cannot change these." };

  const edited = promptAfterEdit(styleFragment(project.data.visual_styles), envelope.data.prompt);
  if ("error" in edited) return { error: edited.error };

  // A later image job reads assets.prompt and must not rebuild it from facts while prompt_stale is false.
  const saved = await supabase.rpc("save_asset_prompt", {
    project_id: envelope.data.projectId,
    episode_id: envelope.data.episodeId,
    asset_id: envelope.data.assetId,
    prompt: edited.prompt,
  });
  if (saved.error) return fromRpc(saved.error);

  revalidatePath(`/projects/${envelope.data.projectId}`);
  revalidatePath(`/episodes/${envelope.data.episodeId}/assets`);
  return { error: null };
}
