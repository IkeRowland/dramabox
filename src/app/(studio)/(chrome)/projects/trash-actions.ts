"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ApiError, requireMember } from "../../../../lib/auth/require-member";
import { createClient } from "../../../../lib/supabase/server";

const idsSchema = z.array(z.uuid()).max(500);
const projectSchema = z.uuid();

export type TrashActionResult = { error: string | null };

function raisedCode(message: string): string {
  const line = message.trim().split("\n")[0]?.trim() ?? "";
  return line.replace(/^ERROR:\s*/i, "");
}

function fromAccess(error: unknown): TrashActionResult | null {
  if (!(error instanceof ApiError)) return null;
  if (error.code === "unauthenticated") return { error: "You need to sign in." };
  return { error: "You cannot change these." };
}

function fromRpc(error: { message: string }): TrashActionResult {
  const code = raisedCode(error.message);
  if (code === "not_authenticated") return { error: "You need to sign in." };
  if (code === "forbidden") return { error: "You cannot change these." };
  return { error: "That action could not be completed." };
}

async function runTrash(
  name: string,
  args: Record<string, unknown>,
  paths: string[],
): Promise<TrashActionResult> {
  try {
    await requireMember();
  } catch (error) {
    const access = fromAccess(error);
    if (access) return access;
    throw error;
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc(name, args);
  if (error) return fromRpc(error);
  for (const path of paths) revalidatePath(path);
  return { error: null };
}

function projectPaths(projectId: string): string[] {
  return ["/projects", `/projects/${projectId}`];
}

function readIds(ids: string[]): string[] | TrashActionResult {
  const parsed = idsSchema.safeParse(ids);
  if (!parsed.success) return { error: "That action could not be completed." };
  return parsed.data;
}

export async function trashProjects(ids: string[]): Promise<TrashActionResult> {
  const parsed = readIds(ids);
  if (!Array.isArray(parsed)) return parsed;
  if (parsed.length === 0) return { error: null };
  return runTrash("trash_projects", { ids: parsed }, ["/projects"]);
}

export async function restoreProjects(ids: string[]): Promise<TrashActionResult> {
  const parsed = readIds(ids);
  if (!Array.isArray(parsed)) return parsed;
  if (parsed.length === 0) return { error: null };
  return runTrash("restore_projects", { ids: parsed }, ["/projects"]);
}

export async function deleteTrashedProjects(ids: string[]): Promise<TrashActionResult> {
  const parsed = readIds(ids);
  if (!Array.isArray(parsed)) return parsed;
  if (parsed.length === 0) return { error: null };
  return runTrash("delete_trashed_projects", { ids: parsed }, ["/projects"]);
}

export async function emptyProjectTrash(): Promise<TrashActionResult> {
  return runTrash("empty_project_trash", {}, ["/projects"]);
}

export async function trashEpisodes(projectId: string, ids: string[]): Promise<TrashActionResult> {
  const project = projectSchema.safeParse(projectId);
  const parsed = readIds(ids);
  if (!project.success || !Array.isArray(parsed)) return { error: "That action could not be completed." };
  if (parsed.length === 0) return { error: null };
  return runTrash("trash_episodes", { ids: parsed }, projectPaths(project.data));
}

export async function restoreEpisodes(projectId: string, ids: string[]): Promise<TrashActionResult> {
  const project = projectSchema.safeParse(projectId);
  const parsed = readIds(ids);
  if (!project.success || !Array.isArray(parsed)) return { error: "That action could not be completed." };
  if (parsed.length === 0) return { error: null };
  return runTrash("restore_episodes", { ids: parsed }, projectPaths(project.data));
}

export async function deleteTrashedEpisodes(
  projectId: string,
  ids: string[],
): Promise<TrashActionResult> {
  const project = projectSchema.safeParse(projectId);
  const parsed = readIds(ids);
  if (!project.success || !Array.isArray(parsed)) return { error: "That action could not be completed." };
  if (parsed.length === 0) return { error: null };
  return runTrash("delete_trashed_episodes", { ids: parsed }, projectPaths(project.data));
}

export async function emptyEpisodeTrash(projectId: string): Promise<TrashActionResult> {
  const project = projectSchema.safeParse(projectId);
  if (!project.success) return { error: "That action could not be completed." };
  return runTrash("empty_episode_trash", { project_id: project.data }, projectPaths(project.data));
}

export async function trashAssets(projectId: string, ids: string[]): Promise<TrashActionResult> {
  const project = projectSchema.safeParse(projectId);
  const parsed = readIds(ids);
  if (!project.success || !Array.isArray(parsed)) return { error: "That action could not be completed." };
  if (parsed.length === 0) return { error: null };
  return runTrash("trash_assets", { ids: parsed }, projectPaths(project.data));
}

export async function restoreAssets(projectId: string, ids: string[]): Promise<TrashActionResult> {
  const project = projectSchema.safeParse(projectId);
  const parsed = readIds(ids);
  if (!project.success || !Array.isArray(parsed)) return { error: "That action could not be completed." };
  if (parsed.length === 0) return { error: null };
  return runTrash("restore_assets", { ids: parsed }, projectPaths(project.data));
}

export async function deleteTrashedAssets(projectId: string, ids: string[]): Promise<TrashActionResult> {
  const project = projectSchema.safeParse(projectId);
  const parsed = readIds(ids);
  if (!project.success || !Array.isArray(parsed)) return { error: "That action could not be completed." };
  if (parsed.length === 0) return { error: null };
  return runTrash("delete_trashed_assets", { ids: parsed }, projectPaths(project.data));
}

export async function emptyAssetTrash(projectId: string): Promise<TrashActionResult> {
  const project = projectSchema.safeParse(projectId);
  if (!project.success) return { error: "That action could not be completed." };
  return runTrash("empty_asset_trash", { project_id: project.data }, projectPaths(project.data));
}
