import { redirect } from "next/navigation";
import { ApiError, requireMember } from "../../../../lib/auth/require-member";
import type { Episode, Season } from "../../../../lib/domain/episode";
import type { Fact } from "../../../../lib/domain/fact";
import { mapFactRow } from "../../../../lib/facts/save-fact";
import { sortFacts } from "../../../../lib/facts/rewrite-prompt";
import { readTargetSeconds } from "../../../../lib/projects/episode-card";
import { readStoredBeats, type StoredBeat } from "../../../../lib/script/beats";
import { parseProjectScriptJob } from "../../../../lib/script/project-script-job";
import { createClient } from "../../../../lib/supabase/server";

export type LoadedEpisode = {
  episode: Episode;
  season: Season;
};

function isStatus(value: string): value is Episode["status"] {
  return value === "draft" || value === "locked" || value === "done";
}

function first<T>(value: T | T[] | null): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

export async function loadEpisode(
  episodeId: string,
): Promise<LoadedEpisode | "suspended" | null> {
  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError && error.code === "suspended") {
      return "suspended";
    }
    if (error instanceof ApiError && error.code === "forbidden") {
      redirect("/settings");
    }
    if (error instanceof ApiError && error.code === "unauthenticated") {
      redirect("/sign-in");
    }
    throw error;
  }

  const supabase = await createClient();
  const loaded = await supabase
    .from("episodes")
    .select(
      "id, season_id, organization_id, position, title, resolution, raw_text, script, script_locked_at, script_revision_id, target_seconds, beats_accepted_at, status, seasons(id, project_id, organization_id, position, boundary, world_rules)",
    )
    .eq("id", episodeId)
    .maybeSingle();

  if (loaded.error || !loaded.data) return null;

  const row = loaded.data as {
    id: string;
    season_id: string;
    organization_id: string;
    position: number;
    title: string;
    resolution: string;
    raw_text: string;
    script: string;
    script_locked_at: string | null;
    script_revision_id: string | null;
    target_seconds: unknown;
    beats_accepted_at: string | null;
    status: string;
    seasons:
      | {
          id: string;
          project_id: string;
          organization_id: string;
          position: number;
          boundary: string;
          world_rules: string;
        }
      | Array<{
          id: string;
          project_id: string;
          organization_id: string;
          position: number;
          boundary: string;
          world_rules: string;
        }>
      | null;
  };

  if (row.organization_id !== member.organizationId || !isStatus(row.status)) {
    return null;
  }

  const seasonRow = first(row.seasons);
  if (
    !seasonRow ||
    seasonRow.id !== row.season_id ||
    seasonRow.organization_id !== member.organizationId
  ) {
    return null;
  }

  return {
    episode: {
      id: row.id,
      seasonId: row.season_id,
      organizationId: row.organization_id,
      position: row.position,
      title: row.title,
      resolution: row.resolution,
      rawText: row.raw_text,
      script: row.script,
      scriptLockedAt: row.script_locked_at,
      scriptRevisionId: typeof row.script_revision_id === "string" ? row.script_revision_id : null,
      targetSeconds: readTargetSeconds(row.target_seconds),
      beatsAcceptedAt:
        typeof row.beats_accepted_at === "string" && row.beats_accepted_at.trim() !== ""
          ? row.beats_accepted_at
          : null,
      status: row.status,
    },
    season: {
      id: seasonRow.id,
      projectId: seasonRow.project_id,
      organizationId: seasonRow.organization_id,
      position: seasonRow.position,
      boundary: seasonRow.boundary,
      worldRules: typeof seasonRow.world_rules === "string" ? seasonRow.world_rules : "",
    },
  };
}

const rewriteStatuses = ["queued", "running", "succeeded", "failed", "blocked", "recoverable"] as const;

export type RewriteJobStatus = (typeof rewriteStatuses)[number];

function isRewriteStatus(value: string): value is RewriteJobStatus {
  return (rewriteStatuses as readonly string[]).includes(value);
}

export async function loadRewriteJobs(
  episodeId: string,
  organizationId: string,
  projectId: string,
): Promise<{
  statuses: RewriteJobStatus[];
  recoverJobId: string | null;
  runningStartedAt: string | null;
  runningCompleted: number;
  runningTotal: number;
} | null> {
  const supabase = await createClient();
  const read = await supabase
    .from("jobs")
    .select("id, status, created_at, output_text")
    .eq("episode_id", episodeId)
    .eq("organization_id", organizationId)
    .eq("stage", "rewrite")
    .order("created_at", { ascending: false });

  if (read.error || !read.data) return null;

  const statuses: RewriteJobStatus[] = [];
  let recoverJobId: string | null = null;
  let runningStartedAt: string | null = null;
  let runningCompleted = 0;
  let runningTotal = 1;
  for (const row of read.data as Array<{ id: string; status: string; created_at?: string; output_text?: string | null }>) {
    if (!isRewriteStatus(row.status)) return null;
    statuses.push(row.status);
    if (recoverJobId === null && row.status === "recoverable") {
      recoverJobId = row.id;
    }
    if (runningStartedAt === null && (row.status === "queued" || row.status === "running")) {
      runningStartedAt = typeof row.created_at === "string" ? row.created_at : null;
      const state = parseProjectScriptJob(typeof row.output_text === "string" ? row.output_text : null, projectId);
      if (state && state.episodeCount > 0) {
        runningTotal = state.episodeCount;
        runningCompleted = Math.max(0, Math.min(state.episodeCount, state.episodeIndex - 1));
      }
    }
  }
  return { statuses, recoverJobId, runningStartedAt, runningCompleted, runningTotal };
}

export async function loadEpisodeFacts(
  episodeId: string,
  organizationId: string,
): Promise<Fact[]> {
  const supabase = await createClient();
  const read = await supabase
    .from("facts")
    .select(
      "id, episode_id, kind, subject, statement, still_true, source_episode_id, from_scene, until_scene",
    )
    .eq("episode_id", episodeId)
    .eq("organization_id", organizationId);

  if (read.error || !read.data) return [];

  const facts: Fact[] = [];
  for (const row of read.data) {
    const fact = mapFactRow(row);
    if (!fact) return [];
    facts.push(fact);
  }
  return sortFacts(facts);
}

export async function loadFactSourceTitles(
  episodeId: string,
  facts: Fact[],
  organizationId: string,
): Promise<Record<string, string>> {
  const sourceIds = [
    ...new Set(
      facts
        .map((fact) => fact.sourceEpisodeId)
        .filter((sourceId) => sourceId !== episodeId && sourceId.length > 0),
    ),
  ];
  if (sourceIds.length === 0) return {};

  const supabase = await createClient();
  const read = await supabase
    .from("episodes")
    .select("id, title")
    .in("id", sourceIds)
    .eq("organization_id", organizationId);

  if (read.error || !read.data) return {};

  const titles: Record<string, string> = {};
  for (const row of read.data as Array<{ id?: unknown; title?: unknown }>) {
    if (typeof row.id !== "string" || typeof row.title !== "string") continue;
    titles[row.id] = row.title;
  }
  return titles;
}

export async function loadEpisodeBeats(
  episodeId: string,
  organizationId: string,
): Promise<StoredBeat[]> {
  const supabase = await createClient();
  const read = await supabase
    .from("episode_beats")
    .select("position, body")
    .eq("episode_id", episodeId)
    .eq("organization_id", organizationId)
    .order("position", { ascending: true });

  if (read.error || !read.data) return [];
  return readStoredBeats(read.data) ?? [];
}
