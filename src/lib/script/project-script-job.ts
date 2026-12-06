import { scriptGrokTimeoutMs } from "../grok/client";
import type { GrokStreamPhase } from "../grok/response-stream";

export const projectScriptKind = "project-scripts";

export const projectScriptStaleMs = scriptGrokTimeoutMs + 30_000;

export function projectScriptJobIsStale(updatedAt: string, nowMs: number): boolean {
  const updated = Date.parse(updatedAt);
  if (!Number.isFinite(updated)) return true;
  return nowMs - updated >= projectScriptStaleMs;
}

export type StoredScriptSlice = {
  episodeId: string;
  title: string;
  start: number;
  end: number;
};

export type ProjectScriptJobState = {
  kind: typeof projectScriptKind;
  projectId: string;
  episodeIndex: number;
  episodeCount: number;
  slices: StoredScriptSlice[];
  grok: GrokStreamPhase | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function storedSlice(value: unknown): StoredScriptSlice | null {
  if (!isRecord(value)) return null;
  if (typeof value.episodeId !== "string" || value.episodeId === "") return null;
  if (typeof value.title !== "string") return null;
  if (typeof value.start !== "number" || typeof value.end !== "number") return null;
  if (!Number.isInteger(value.start) || !Number.isInteger(value.end)) return null;
  if (value.start < 0 || value.end < value.start) return null;
  return {
    episodeId: value.episodeId,
    title: value.title,
    start: value.start,
    end: value.end,
  };
}

export function emptyProjectScriptJob(projectId: string): ProjectScriptJobState {
  return {
    kind: projectScriptKind,
    projectId,
    episodeIndex: 1,
    episodeCount: 1,
    slices: [],
    grok: null,
  };
}

export function parseProjectScriptJob(
  output: string | null,
  projectId: string,
): ProjectScriptJobState | null {
  if (output === null || output.trim() === "") return null;
  let payload: unknown;
  try {
    payload = JSON.parse(output);
  } catch {
    return null;
  }
  if (!isRecord(payload) || payload.kind !== projectScriptKind) return null;
  if (payload.projectId !== projectId) return null;
  if (typeof payload.episodeIndex !== "number" || typeof payload.episodeCount !== "number") return null;
  if (!Array.isArray(payload.slices)) return null;
  const slices: StoredScriptSlice[] = [];
  for (const item of payload.slices) {
    const slice = storedSlice(item);
    if (!slice) return null;
    slices.push(slice);
  }
  const grok = payload.grok === "thinking" || payload.grok === "writing" ? payload.grok : null;
  return {
    kind: projectScriptKind,
    projectId,
    episodeIndex: payload.episodeIndex,
    episodeCount: payload.episodeCount,
    slices,
    grok,
  };
}

export function projectScriptJobText(state: ProjectScriptJobState): string {
  return JSON.stringify(state);
}

export function writingEpisodeLabel(state: Pick<ProjectScriptJobState, "episodeIndex" | "episodeCount">): string {
  const episodeIndex = state.episodeIndex > 0 ? state.episodeIndex : 1;
  const episodeCount = state.episodeCount > 0 ? state.episodeCount : episodeIndex;
  return `Writing episode ${episodeIndex} of ${episodeCount}`;
}
