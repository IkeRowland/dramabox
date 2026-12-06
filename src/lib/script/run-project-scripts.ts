import { grokText, grokTextStream } from "../grok/client";
import { after } from "next/server";
import { openOrganizationGrokKey } from "../organizations/grok-key";
import { createAdminClient } from "../supabase/admin";
import { createClient } from "../supabase/server";
import {
  emptyProjectScriptJob,
  parseProjectScriptJob,
  projectScriptJobIsStale,
  projectScriptJobText,
  projectScriptStaleMs,
} from "./project-script-job";
import {
  scriptUnreadableMessage,
  writeProjectScripts,
  type ProjectScriptEpisode,
} from "./write-project-scripts";

type ScriptDb = Awaited<ReturnType<typeof createClient>>;

function rowsOf(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is Record<string, unknown> => typeof row === "object" && row !== null);
}

function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function failJob(
  admin: ReturnType<typeof createAdminClient>,
  jobId: string,
  organizationId: string,
): Promise<void> {
  await admin
    .from("jobs")
    .update({ status: "failed", failure_reason: scriptUnreadableMessage })
    .eq("id", jobId)
    .eq("organization_id", organizationId);
}

export async function startProjectScriptJob(input: {
  projectId: string;
  organizationId: string;
  sourceText: string;
  supabase: ScriptDb;
}): Promise<{ ok: true; jobId: string } | { ok: false; message: string }> {
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { ok: false, message: "That project could not be created." };
  }

  const stored = await admin
    .from("projects")
    .update({ source_text: input.sourceText })
    .eq("id", input.projectId)
    .eq("organization_id", input.organizationId);
  if (stored.error) return { ok: false, message: "That project could not be created." };

  const seasons = await input.supabase
    .from("seasons")
    .select("id, position")
    .eq("project_id", input.projectId)
    .order("position", { ascending: true });
  const season = rowsOf(seasons.data)[0];
  const seasonId = season && typeof season.id === "string" ? season.id : null;
  if (seasons.error || seasonId === null) return { ok: false, message: "That project could not be created." };

  const episodes = await input.supabase
    .from("episodes")
    .select("id, position")
    .eq("season_id", seasonId)
    .order("position", { ascending: true });
  const episode = rowsOf(episodes.data)[0];
  const episodeId = episode && typeof episode.id === "string" ? episode.id : null;
  if (episodes.error || episodeId === null) return { ok: false, message: "That project could not be created." };

  const inserted = await admin
    .from("jobs")
    .insert({
      organization_id: input.organizationId,
      episode_id: episodeId,
      shot_id: null,
      stage: "rewrite",
      status: "running",
      amount_usd: null,
      credit_charge: 0,
      balance_kind: "sandbox",
      provider_billed: false,
      failure_code: null,
      failure_reason: null,
      model_id: "grok-4.7",
      output_text: projectScriptJobText(emptyProjectScriptJob(input.projectId)),
    })
    .select("id")
    .single();
  const jobId = (inserted.data as { id?: unknown } | null)?.id;
  if (inserted.error || typeof jobId !== "string") {
    return { ok: false, message: "That project could not be created." };
  }
  return { ok: true, jobId };
}

export async function runProjectScriptJob(input: {
  jobId: string;
  projectId: string;
  organizationId: string;
  supabase: ScriptDb;
}): Promise<void> {
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return;
  }

  const loaded = await admin
    .from("jobs")
    .select("id, output_text, status")
    .eq("id", input.jobId)
    .eq("organization_id", input.organizationId)
    .maybeSingle();
  const row = loaded.data as { output_text?: unknown; status?: unknown } | null;
  const job = parseProjectScriptJob(textOf(row?.output_text) || null, input.projectId);
  if (loaded.error || !job || row?.status === "succeeded") return;

  const project = await input.supabase
    .from("projects")
    .select("source_text, prompt_pack_id")
    .eq("id", input.projectId)
    .maybeSingle();
  const projectRow = project.data as { source_text?: unknown; prompt_pack_id?: unknown } | null;
  if (project.error || !projectRow) {
    await failJob(admin, input.jobId, input.organizationId);
    return;
  }

  let packBody: string | null = null;
  if (typeof projectRow.prompt_pack_id === "string") {
    const pack = await input.supabase
      .from("prompt_packs")
      .select("body")
      .eq("id", projectRow.prompt_pack_id)
      .maybeSingle();
    const body = (pack.data as { body?: unknown } | null)?.body;
    if (!pack.error && typeof body === "string") packBody = body;
  }

  const seasons = await input.supabase
    .from("seasons")
    .select("id, world_rules, position")
    .eq("project_id", input.projectId)
    .order("position", { ascending: true });
  const season = rowsOf(seasons.data)[0];
  const seasonId = season && typeof season.id === "string" ? season.id : null;
  if (seasons.error || seasonId === null) {
    await failJob(admin, input.jobId, input.organizationId);
    return;
  }

  const listed = await input.supabase
    .from("episodes")
    .select("id, position, title, script, raw_text, trashed_at")
    .eq("season_id", seasonId)
    .order("position", { ascending: true });
  if (listed.error) {
    await failJob(admin, input.jobId, input.organizationId);
    return;
  }

  const episodes: ProjectScriptEpisode[] = [];
  for (const record of rowsOf(listed.data)) {
    if (record.trashed_at != null) continue;
    if (typeof record.id !== "string" || typeof record.position !== "number") continue;
    episodes.push({
      id: record.id,
      position: record.position,
      script: textOf(record.script),
      rawText: textOf(record.raw_text),
      title: textOf(record.title),
    });
  }

  await writeProjectScripts(
    {
      sourceText: textOf(projectRow.source_text),
      seasonId,
      worldRules: textOf(season.world_rules),
      packBody,
      episodes,
      job,
    },
    {
      grokText,
      streamText: grokTextStream,
      openKey: () => openOrganizationGrokKey(input.organizationId),
      addEpisode: async (seasonIdToAdd) => {
        const created = await input.supabase.rpc("add_episode", { season_id: seasonIdToAdd });
        return created.error || typeof created.data !== "string" ? null : created.data;
      },
      saveEpisode: async (episodeId, fields) => {
        const patch: { script?: string; raw_text?: string; title?: string } = {};
        if (fields.script !== undefined) patch.script = fields.script;
        if (fields.rawText !== undefined) patch.raw_text = fields.rawText;
        if (fields.title !== undefined) patch.title = fields.title;
        const saved = await admin
          .from("episodes")
          .update(patch)
          .eq("id", episodeId)
          .eq("organization_id", input.organizationId);
        return !saved.error;
      },
      saveFact: async (episodeId, fact) => {
        const saved = await input.supabase.rpc("save_episode_fact", {
          episode_id: episodeId,
          fact_id: null,
          kind: fact.kind,
          subject: fact.subject,
          statement: fact.statement,
          still_true: fact.untilScene === null,
          from_scene: fact.fromScene,
          until_scene: fact.untilScene,
        });
        return !saved.error;
      },
      updateJob: async (next) => {
        await admin
          .from("jobs")
          .update({
            status: next.status,
            failure_reason: next.failureReason,
            output_text: projectScriptJobText(next),
            updated_at: new Date().toISOString(),
          })
          .eq("id", input.jobId)
          .eq("organization_id", input.organizationId);
      },
    },
  );
}

export async function settleProjectScriptJob(input: {
  jobId: string;
  projectId: string;
  organizationId: string;
  supabase: ScriptDb;
}): Promise<void> {
  try {
    await runProjectScriptJob(input);
  } catch {
    try {
      const admin = createAdminClient();
      await admin
        .from("jobs")
        .update({
          status: "failed",
          failure_reason: scriptUnreadableMessage,
          updated_at: new Date().toISOString(),
        })
        .eq("id", input.jobId)
        .eq("organization_id", input.organizationId)
        .eq("status", "running");
    } catch {
      return;
    }
  }
}

export async function claimStaleProjectScriptJob(input: {
  episodeId: string;
  organizationId: string;
  projectId: string;
  nowMs?: number;
}): Promise<{ jobId: string } | null> {
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return null;
  }

  const listed = await admin
    .from("jobs")
    .select("id, output_text, updated_at")
    .eq("episode_id", input.episodeId)
    .eq("organization_id", input.organizationId)
    .eq("stage", "rewrite")
    .eq("status", "running")
    .order("created_at", { ascending: false })
    .limit(1);
  const row = rowsOf(listed.data)[0];
  if (listed.error || !row || typeof row.id !== "string") return null;
  const output = textOf(row.output_text);
  if (!parseProjectScriptJob(output === "" ? null : output, input.projectId)) return null;
  const updatedAt = textOf(row.updated_at);
  const nowMs = input.nowMs ?? Date.now();
  if (!projectScriptJobIsStale(updatedAt, nowMs)) return null;

  const claimed = await admin
    .from("jobs")
    .update({ updated_at: new Date(nowMs).toISOString() })
    .eq("id", row.id)
    .eq("organization_id", input.organizationId)
    .eq("status", "running")
    .lt("updated_at", new Date(nowMs - projectScriptStaleMs).toISOString())
    .select("id");
  if (claimed.error || !Array.isArray(claimed.data) || claimed.data.length === 0) return null;
  return { jobId: row.id };
}

export async function resumeStaleProjectScriptJob(input: {
  episodeId: string;
  organizationId: string;
  projectId: string;
}): Promise<void> {
  const supabase = await createClient();
  const resumed = await claimStaleProjectScriptJob(input);
  if (!resumed) return;
  const jobId = resumed.jobId;
  const projectId = input.projectId;
  const organizationId = input.organizationId;
  after(async () => {
    await settleProjectScriptJob({ jobId, projectId, organizationId, supabase });
  });
}
