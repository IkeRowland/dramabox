import {
  bindExtraction,
  extractContradictionMessage,
  parseExtractBlocks,
  type AddedExtractFact,
  type ExistingAsset,
  type ExtractWrite,
} from "../assets/extract-bind";
import { extractPrompt } from "../assets/extract-prompt";
import type { Fact } from "../domain/fact";
import type { ExtractKind } from "../domain/job";
import { mapFactRow } from "../facts/save-fact";
import { sortFacts } from "../facts/rewrite-prompt";
import { episodeRewritePrompt, parseProfessionalScript, type ScriptFactLine } from "../script/professional-prompt";
import { grokRequestFailedMessage, type GrokJobPatch } from "../grok/client";
import type { GrokStreamPhase } from "../grok/response-stream";
import {
  buildAssetPrompt,
  buildBeatPrompt,
  buildStylePrompt,
  parseStyleDevelop,
  type StyleDevelopText,
  type StyleReferenceKind,
  type StyleRole,
} from "../prompts/build";
import { sheetFileName, sheetStorageKey, stillFileName } from "../assets/sheet";
import { createAdminClient } from "../supabase/admin";

export type GrokStage = "rewrite" | "beats" | "extract" | "prompt" | "style" | "sheet" | "still" | "motion" | "video";

export type GrokStylePart = "text" | "style" | "light" | "camera";

export type GrokJob = {
  id: string;
  organizationId: string;
  stage: GrokStage;
  episodeId: string | null;
  extractKind: ExtractKind | null;
  visualStyleId: string | null;
  stylePart: GrokStylePart | null;
  prompt: string;
  ownerImageRoles: StyleRole[];
  assetId?: string | null;
  projectId?: string | null;
};

const textStages = new Set<GrokStage>(["rewrite", "beats", "extract", "prompt", "style"]);
const videoStages = new Set<GrokStage>(["motion", "video"]);
const imageStages = new Set<GrokStage>(["sheet", "still"]);

export function isPostedGrokStage(stage: string): stage is GrokStage {
  return textStages.has(stage as GrokStage) || videoStages.has(stage as GrokStage) || imageStages.has(stage as GrokStage);
}

function isExtractKind(value: unknown): value is ExtractKind {
  return value === "character" || value === "scene" || value === "prop";
}

function isStylePart(value: unknown): value is GrokStylePart {
  return value === "text" || value === "style" || value === "light" || value === "camera";
}

function isStyleRole(value: string): value is StyleRole {
  return value === "style" || value === "light" || value === "camera";
}

function isReferenceKind(value: string): value is StyleReferenceKind {
  return value === "image" || value === "clip" || value === "url";
}

type Admin = ReturnType<typeof createAdminClient>;

function adminOrNull(): Admin | null {
  try {
    return createAdminClient();
  } catch {
    return null;
  }
}

async function activeKindNames(
  admin: Admin,
  organizationId: string,
  seasonId: unknown,
  kind: ExtractKind,
): Promise<string[]> {
  if (typeof seasonId !== "string") return [];
  const season = await admin.from("seasons").select("project_id").eq("id", seasonId).maybeSingle();
  const projectId = (season.data as { project_id?: unknown } | null)?.project_id;
  if (season.error || typeof projectId !== "string") return [];
  const assets = await admin
    .from("assets")
    .select("name, kind, deleted_at, trashed_at")
    .eq("project_id", projectId)
    .eq("organization_id", organizationId);
  if (assets.error || !Array.isArray(assets.data)) return [];
  const names: string[] = [];
  for (const row of assets.data) {
    if (!row || typeof row !== "object") continue;
    const record = row as { name?: unknown; kind?: unknown; deleted_at?: unknown; trashed_at?: unknown };
    if (record.kind !== kind || typeof record.name !== "string") continue;
    if (record.deleted_at != null || record.trashed_at != null) continue;
    names.push(record.name);
  }
  return names;
}

async function episodePrompt(
  admin: Admin,
  job: { organizationId: string; episodeId: string; stage: GrokStage; extractKind: ExtractKind | null },
): Promise<string> {
  const episode = await admin
    .from("episodes")
    .select("raw_text, script, target_seconds, season_id")
    .eq("id", job.episodeId)
    .eq("organization_id", job.organizationId)
    .maybeSingle();
  const row = episode.data as {
    raw_text?: unknown;
    script?: unknown;
    target_seconds?: unknown;
    season_id?: unknown;
  } | null;
  if (episode.error || !row) return "";

  if (job.stage === "beats") {
    const raw = typeof row.raw_text === "string" ? row.raw_text : "";
    const seconds = typeof row.target_seconds === "number" ? row.target_seconds : 0;
    if (raw.trim() === "" || seconds <= 0) return "";
    return buildBeatPrompt(raw, seconds);
  }

  if (job.stage === "extract") {
    const script = typeof row.script === "string" ? row.script : "";
    if (!job.extractKind || script.trim() === "") return "";
    const names = await activeKindNames(admin, job.organizationId, row.season_id, job.extractKind);
    return extractPrompt(job.extractKind, script, names, []);
  }

  if (job.stage !== "rewrite") return "";

  const raw = typeof row.raw_text === "string" ? row.raw_text : "";
  const script = typeof row.script === "string" ? row.script : "";
  const context = await rewritePromptContext(admin, job.organizationId, row.season_id, job.episodeId);
  return episodeRewritePrompt(script, raw, context);
}

async function rewritePromptContext(
  admin: Admin,
  organizationId: string,
  seasonId: unknown,
  episodeId: string,
): Promise<{ worldRules: string; packBody: string | null; facts: Fact[] }> {
  let worldRules = "";
  let packBody: string | null = null;
  if (typeof seasonId === "string") {
    const season = await admin
      .from("seasons")
      .select("world_rules, project_id")
      .eq("id", seasonId)
      .maybeSingle();
    const seasonRow = season.data as { world_rules?: unknown; project_id?: unknown } | null;
    if (!season.error && seasonRow) {
      if (typeof seasonRow.world_rules === "string") worldRules = seasonRow.world_rules;
      if (typeof seasonRow.project_id === "string") {
        const project = await admin
          .from("projects")
          .select("prompt_pack_id")
          .eq("id", seasonRow.project_id)
          .eq("organization_id", organizationId)
          .maybeSingle();
        const packId = (project.data as { prompt_pack_id?: unknown } | null)?.prompt_pack_id;
        if (!project.error && typeof packId === "string") {
          const pack = await admin
            .from("prompt_packs")
            .select("body")
            .eq("id", packId)
            .eq("organization_id", organizationId)
            .maybeSingle();
          const body = (pack.data as { body?: unknown } | null)?.body;
          if (!pack.error && typeof body === "string") packBody = body;
        }
      }
    }
  }
  const factsRead = await admin
    .from("facts")
    .select("id, episode_id, kind, subject, statement, still_true, source_episode_id, from_scene, until_scene")
    .eq("episode_id", episodeId)
    .eq("organization_id", organizationId);
  const facts = sortFacts(
    ((factsRead.data ?? []) as unknown[]).flatMap((factRow) => {
      const fact = mapFactRow(factRow);
      return fact ? [fact] : [];
    }),
  );
  return { worldRules, packBody, facts };
}

async function stylePrompt(
  admin: Admin,
  organizationId: string,
  styleId: string,
): Promise<{ prompt: string; ownerImageRoles: StyleRole[] }> {
  const style = await admin
    .from("visual_styles")
    .select("brief")
    .eq("id", styleId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  const brief = (style.data as { brief?: unknown } | null)?.brief;
  if (style.error || typeof brief !== "string") return { prompt: "", ownerImageRoles: [] };

  const listed = await admin
    .from("visual_style_references")
    .select("origin, kind, role, take_note, leave_note, rights_confirmed, extract")
    .eq("style_id", styleId)
    .eq("organization_id", organizationId)
    .eq("origin", "owner");
  const references = ((listed.data ?? []) as Array<Record<string, unknown>>).flatMap((reference) => {
    if (typeof reference.kind !== "string" || !isReferenceKind(reference.kind)) return [];
    if (typeof reference.role !== "string" || !isStyleRole(reference.role)) return [];
    if (reference.rights_confirmed !== true) return [];
    const page = typeof reference.extract === "string" ? reference.extract : undefined;
    return [
      {
        kind: reference.kind,
        role: reference.role,
        take: typeof reference.take_note === "string" ? reference.take_note : "",
        leave: typeof reference.leave_note === "string" ? reference.leave_note : "",
        rightsConfirmed: true,
        page,
      },
    ];
  });
  const ownerImageRoles = references.filter((reference) => reference.kind === "image").map((reference) => reference.role);
  return { prompt: buildStylePrompt(brief, references), ownerImageRoles };
}

async function stillInstruction(
  admin: Admin,
  organizationId: string,
  episodeId: string,
  assetId: string,
): Promise<string> {
  const asset = await admin
    .from("assets")
    .select("project_id, kind, name, facts, side")
    .eq("id", assetId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  const row = asset.data as {
    project_id?: unknown;
    kind?: unknown;
    name?: unknown;
    facts?: unknown;
    side?: unknown;
  } | null;
  if (asset.error || !row || typeof row.project_id !== "string" || typeof row.name !== "string") return "";
  if (row.kind !== "character" && row.kind !== "scene" && row.kind !== "prop") return "";

  const project = await admin
    .from("projects")
    .select("aspect_ratio, prompt_pack_id")
    .eq("id", row.project_id)
    .eq("organization_id", organizationId)
    .maybeSingle();
  const projectRow = project.data as { aspect_ratio?: unknown; prompt_pack_id?: unknown } | null;
  const aspectRatio = projectRow?.aspect_ratio === "9:16" ? "9:16" : "16:9";
  let packBody: string | null = null;
  if (!project.error && projectRow && typeof projectRow.prompt_pack_id === "string") {
    const pack = await admin
      .from("prompt_packs")
      .select("body")
      .eq("id", projectRow.prompt_pack_id)
      .eq("organization_id", organizationId)
      .maybeSingle();
    const body = (pack.data as { body?: unknown } | null)?.body;
    if (!pack.error && typeof body === "string") packBody = body;
  }

  const cast = await admin
    .from("assets")
    .select("name, kind, deleted_at, trashed_at")
    .eq("project_id", row.project_id)
    .eq("organization_id", organizationId)
    .eq("kind", "character");
  const otherNames = ((cast.data ?? []) as Array<{ name?: unknown; deleted_at?: unknown; trashed_at?: unknown }>).flatMap(
    (person) => {
      if (typeof person.name !== "string" || person.name === row.name) return [];
      if (person.deleted_at != null || person.trashed_at != null) return [];
      return [person.name];
    },
  );

  const factsRead = await admin
    .from("facts")
    .select("id, episode_id, kind, subject, statement, still_true, source_episode_id, from_scene, until_scene")
    .eq("episode_id", episodeId)
    .eq("organization_id", organizationId);
  const seasonFacts = sortFacts(
    ((factsRead.data ?? []) as unknown[]).flatMap((factRow) => {
      const fact = mapFactRow(factRow);
      return fact ? [fact] : [];
    }),
  );

  const side = row.side === "interior" || row.side === "exterior" ? row.side : null;
  return buildAssetPrompt({
    kind: row.kind,
    name: row.name,
    facts: stringFacts(row.facts),
    aspectRatio,
    otherNames,
    seasonFacts,
    packBody,
    side,
  });
}

export async function loadGrokJob(jobId: string, organizationId: string): Promise<GrokJob | null> {
  const admin = adminOrNull();
  if (!admin) return null;
  const loaded = await admin
    .from("jobs")
    .select("id, organization_id, episode_id, stage, extract_kind, visual_style_id, style_part, asset_id")
    .eq("id", jobId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  const row = loaded.data as {
    id?: unknown;
    organization_id?: unknown;
    episode_id?: unknown;
    stage?: unknown;
    extract_kind?: unknown;
    visual_style_id?: unknown;
    style_part?: unknown;
    asset_id?: unknown;
  } | null;
  if (loaded.error || !row || row.id !== jobId || row.organization_id !== organizationId) return null;
  if (typeof row.stage !== "string" || !isPostedGrokStage(row.stage)) return null;

  const episodeId = typeof row.episode_id === "string" ? row.episode_id : null;
  const visualStyleId = typeof row.visual_style_id === "string" ? row.visual_style_id : null;
  const extractKind = isExtractKind(row.extract_kind) ? row.extract_kind : null;
  const stylePart = isStylePart(row.style_part) ? row.style_part : null;
  const job: GrokJob = {
    id: jobId,
    organizationId,
    stage: row.stage,
    episodeId,
    extractKind,
    visualStyleId,
    stylePart,
    prompt: "",
    ownerImageRoles: [],
  };

  if (row.stage === "prompt") {
    const assetId = typeof row.asset_id === "string" ? row.asset_id : null;
    job.assetId = assetId;
    if (!assetId || !episodeId) return job;
    job.prompt = await stillInstruction(admin, organizationId, episodeId, assetId);
    return job;
  }
  if (row.stage === "motion" || row.stage === "video") return job;
  if (row.stage === "sheet" || row.stage === "still") {
    const assetId = typeof row.asset_id === "string" ? row.asset_id : null;
    job.assetId = assetId;
    if (!assetId) return job;
    const asset = await admin
      .from("assets")
      .select("prompt, project_id, prompt_stale")
      .eq("id", assetId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    const stored = asset.data as { prompt?: unknown; project_id?: unknown; prompt_stale?: unknown } | null;
    if (asset.error || !stored) return job;
    job.projectId = typeof stored.project_id === "string" ? stored.project_id : null;
    if (stored.prompt_stale === true) return job;
    job.prompt = typeof stored.prompt === "string" ? stored.prompt : "";
    return job;
  }
  if (row.stage === "style") {
    if (!visualStyleId) return job;
    if (stylePart && stylePart !== "text") return job;
    const built = await stylePrompt(admin, organizationId, visualStyleId);
    job.prompt = built.prompt;
    job.ownerImageRoles = built.ownerImageRoles;
    return job;
  }
  if (!episodeId) return job;
  job.prompt = await episodePrompt(admin, {
    organizationId,
    episodeId,
    stage: row.stage,
    extractKind,
  });
  return job;
}

function jobColumns(patch: GrokJobPatch): {
  model_id: string;
  usage: unknown | null;
  status: "succeeded" | "failed";
  failure_reason: string | null;
  output_text: string | null;
} {
  return {
    model_id: patch.model_id,
    usage: patch.usage,
    status: patch.status,
    failure_reason: patch.failure_reason,
    output_text: patch.output_text,
  };
}

export async function saveParsedRewrite(
  output: string,
  store: {
    saveScript: (script: string) => Promise<boolean>;
    replaceFacts: (facts: readonly ScriptFactLine[]) => Promise<boolean>;
  },
): Promise<boolean> {
  const parsed = parseProfessionalScript(output);
  if (!parsed.ok) return false;
  const factsSaved = await store.replaceFacts(parsed.facts);
  if (!factsSaved) return false;
  return store.saveScript(parsed.script);
}

async function replaceEpisodeFacts(
  admin: Admin,
  episodeId: string,
  organizationId: string,
  facts: readonly ScriptFactLine[],
): Promise<boolean> {
  const removed = await admin
    .from("facts")
    .delete()
    .eq("episode_id", episodeId)
    .eq("organization_id", organizationId);
  if (removed.error) return false;
  const rows = facts.flatMap((fact) => {
    const subject = fact.subject.trim();
    const statement = fact.statement.trim();
    if (subject === "" || statement === "") return [];
    return [
      {
        episode_id: episodeId,
        organization_id: organizationId,
        kind: fact.kind,
        subject,
        statement,
        still_true: fact.untilScene === null,
        source_episode_id: episodeId,
        from_scene: fact.fromScene,
        until_scene: fact.untilScene,
      },
    ];
  });
  if (rows.length === 0) return true;
  const inserted = await admin.from("facts").insert(rows);
  return !inserted.error;
}

async function applyText(admin: Admin, job: GrokJob, text: string): Promise<boolean> {
  if (job.stage === "rewrite" && job.episodeId) {
    const episodeId = job.episodeId;
    return saveParsedRewrite(text, {
      replaceFacts: (facts) => replaceEpisodeFacts(admin, episodeId, job.organizationId, facts),
      saveScript: async (script) => {
        const saved = await admin
          .from("episodes")
          .update({ script })
          .eq("id", episodeId)
          .eq("organization_id", job.organizationId);
        return !saved.error;
      },
    });
  }
  if (job.stage === "beats" && job.episodeId) {
    const bodies = text.split("\n").flatMap((line) => {
      const trimmed = line.trim();
      if (!trimmed.startsWith("Beat:")) return [];
      const body = trimmed.slice("Beat:".length).trim();
      return body === "" ? [] : [body];
    });
    if (bodies.length === 0) return false;
    const removed = await admin
      .from("episode_beats")
      .delete()
      .eq("episode_id", job.episodeId)
      .eq("organization_id", job.organizationId);
    if (removed.error) return false;
    const inserted = await admin.from("episode_beats").insert(
      bodies.map((body, index) => ({
        episode_id: job.episodeId,
        organization_id: job.organizationId,
        position: index + 1,
        body,
      })),
    );
    return !inserted.error;
  }
  return true;
}

export type ExtractApplyPlan = {
  writes: ExtractWrite[];
  addedFacts: AddedExtractFact[];
};

export function extractApplyPlan(
  kind: ExtractKind,
  outputText: string,
  existing: readonly ExistingAsset[],
  facts: readonly Fact[],
): ExtractApplyPlan | null {
  const parsed = parseExtractBlocks(kind, outputText);
  const bound = bindExtraction(kind, parsed, existing, facts);
  if (bound.writes.length === 0) {
    if (kind === "prop" && bound.contradiction === null) return { writes: [], addedFacts: [] };
    return null;
  }
  return { writes: bound.writes, addedFacts: bound.addedFacts };
}

export function extractApplyFailure(
  kind: ExtractKind,
  outputText: string,
  existing: readonly ExistingAsset[],
  facts: readonly Fact[],
): string {
  const parsed = parseExtractBlocks(kind, outputText);
  const bound = bindExtraction(kind, parsed, existing, facts);
  if (bound.contradiction) return extractContradictionMessage(bound.contradiction);
  return grokRequestFailedMessage;
}

export type ExtractApplyArgs = {
  job_id: string;
  status: "succeeded";
  amount_usd: null;
  provider_billed: false;
  failure_code: null;
  failure_reason: null;
  void_debit: false;
  writes: ExtractWrite[];
  added_facts: AddedExtractFact[];
};

export function extractApplyArgs(jobId: string, plan: ExtractApplyPlan): ExtractApplyArgs {
  return {
    job_id: jobId,
    status: "succeeded",
    amount_usd: null,
    provider_billed: false,
    failure_code: null,
    failure_reason: null,
    void_debit: false,
    writes: plan.writes,
    added_facts: plan.addedFacts,
  };
}

export async function applyGrokExtractResult(
  client: {
    rpc: (fn: "apply_extract_result", args: ExtractApplyArgs) => Promise<{ error: { message: string } | null }>;
  },
  jobId: string,
  plan: ExtractApplyPlan,
): Promise<boolean> {
  const result = await client.rpc("apply_extract_result", extractApplyArgs(jobId, plan));
  return result.error === null;
}

function stringFacts(value: unknown): Record<string, string> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const facts: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") facts[key] = item;
  }
  return facts;
}

async function loadExtractContext(
  admin: Admin,
  job: GrokJob,
): Promise<{ existing: ExistingAsset[]; facts: Fact[] } | null> {
  if (!job.episodeId || !job.extractKind) return null;
  const episode = await admin
    .from("episodes")
    .select("season_id")
    .eq("id", job.episodeId)
    .eq("organization_id", job.organizationId)
    .maybeSingle();
  const seasonId = (episode.data as { season_id?: unknown } | null)?.season_id;
  if (episode.error || typeof seasonId !== "string") return null;
  const season = await admin.from("seasons").select("project_id").eq("id", seasonId).maybeSingle();
  const projectId = (season.data as { project_id?: unknown } | null)?.project_id;
  if (season.error || typeof projectId !== "string") return null;
  const assets = await admin
    .from("assets")
    .select("id, kind, name, facts, deleted_at, trashed_at")
    .eq("project_id", projectId)
    .eq("organization_id", job.organizationId);
  if (assets.error || !Array.isArray(assets.data)) return null;
  const existing: ExistingAsset[] = [];
  for (const row of assets.data) {
    if (typeof row !== "object" || row === null) return null;
    const record = row as {
      id?: unknown;
      kind?: unknown;
      name?: unknown;
      facts?: unknown;
      deleted_at?: unknown;
      trashed_at?: unknown;
    };
    if (record.kind !== "character" && record.kind !== "scene" && record.kind !== "prop") return null;
    if (typeof record.id !== "string" || typeof record.name !== "string") return null;
    existing.push({
      id: record.id,
      kind: record.kind,
      name: record.name,
      facts: stringFacts(record.facts),
      deletedAt: typeof record.deleted_at === "string" ? record.deleted_at : null,
      trashedAt: typeof record.trashed_at === "string" ? record.trashed_at : null,
    });
  }
  const factRows = await admin
    .from("facts")
    .select("id, episode_id, kind, subject, statement, still_true, source_episode_id, from_scene, until_scene")
    .eq("episode_id", job.episodeId)
    .eq("organization_id", job.organizationId);
  if (factRows.error || !Array.isArray(factRows.data)) return null;
  const facts: Fact[] = [];
  for (const row of factRows.data) {
    const fact = mapFactRow(row);
    if (!fact) return null;
    facts.push(fact);
  }
  return { existing, facts };
}

async function applyExtract(admin: Admin, job: GrokJob, outputText: string): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!job.extractKind) return { ok: false, message: grokRequestFailedMessage };
  const context = await loadExtractContext(admin, job);
  if (!context) return { ok: false, message: grokRequestFailedMessage };
  const plan = extractApplyPlan(job.extractKind, outputText, context.existing, context.facts);
  if (!plan) {
    return {
      ok: false,
      message: extractApplyFailure(job.extractKind, outputText, context.existing, context.facts),
    };
  }
  const applied = await applyGrokExtractResult(
    {
      rpc: async (fn, args) => admin.rpc(fn, args),
    },
    job.id,
    plan,
  );
  if (!applied) return { ok: false, message: grokRequestFailedMessage };
  return { ok: true };
}

export async function noteRewritePhase(jobId: string, phase: GrokStreamPhase): Promise<void> {
  const admin = adminOrNull();
  if (!admin || jobId.trim() === "") return;
  await admin
    .from("jobs")
    .update({
      output_text: JSON.stringify({ kind: "grok-stream", phase }),
      updated_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .eq("status", "running");
}

export async function recordGrokJob(job: GrokJob, patch: GrokJobPatch): Promise<void> {
  const admin = adminOrNull();
  if (!admin) return;
  let next = patch;
  if (patch.status === "succeeded" && patch.output_text && (job.stage === "rewrite" || job.stage === "beats")) {
    const applied = await applyText(admin, job, patch.output_text);
    if (!applied) {
      next = {
        ...patch,
        status: "failed",
        failure_reason: grokRequestFailedMessage,
      };
    }
  }
  if (patch.status === "succeeded" && patch.output_text && job.stage === "extract" && next.status === "succeeded") {
    const applied = await applyExtract(admin, job, patch.output_text);
    if (!applied.ok) {
      next = {
        ...patch,
        status: "failed",
        failure_reason: applied.message,
      };
    }
  }
  if (patch.status === "succeeded" && patch.output_text && job.stage === "prompt" && next.status === "succeeded") {
    const passage = patch.output_text.trim();
    const applied =
      passage === ""
        ? { error: { message: grokRequestFailedMessage } }
        : await admin.rpc("apply_still_prompt_result", {
            job_id: job.id,
            status: "succeeded",
            amount_usd: null,
            provider_billed: false,
            failure_code: null,
            failure_reason: null,
            void_debit: false,
            passage,
          });
    if (applied.error) {
      next = {
        ...patch,
        status: "failed",
        failure_reason: grokRequestFailedMessage,
      };
    }
  }
  await admin.from("jobs").update(jobColumns(next)).eq("id", job.id).eq("organization_id", job.organizationId);
}

export async function saveStyleText(job: GrokJob, parsed: StyleDevelopText): Promise<void> {
  if (!job.visualStyleId) return;
  const admin = adminOrNull();
  if (!admin) return;
  await admin
    .from("visual_styles")
    .update({
      look_line: parsed.lookLine,
      description: parsed.description,
      prompt_fragment: parsed.prompt,
      rules: parsed.rules,
    })
    .eq("id", job.visualStyleId)
    .eq("organization_id", job.organizationId);
}

function pictureContentType(bytes: Uint8Array, header: string | null): string {
  if (header && header.startsWith("image/")) return header.split(";")[0] ?? "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return "image/png";
}

async function storePictureBytes(
  admin: Admin,
  path: string,
  output: string,
  bucket = "style-references",
): Promise<boolean> {
  let bytes: Uint8Array;
  let header: string | null = null;
  if (output.startsWith("https://") || output.startsWith("http://")) {
    try {
      const response = await fetch(output, { redirect: "follow", cache: "no-store" });
      if (!response.ok) return false;
      header = response.headers.get("content-type");
      bytes = new Uint8Array(await response.arrayBuffer());
    } catch {
      return false;
    }
  } else {
    try {
      bytes = Uint8Array.from(Buffer.from(output, "base64"));
    } catch {
      return false;
    }
  }
  if (bytes.byteLength === 0) return false;
  const uploaded = await admin.storage.from(bucket).upload(path, bytes, {
    contentType: pictureContentType(bytes, header),
    upsert: true,
  });
  return !uploaded.error;
}

export async function recordStylePicture(job: GrokJob, part: StyleRole, patch: GrokJobPatch): Promise<void> {
  if (!job.visualStyleId) return;
  const admin = adminOrNull();
  if (!admin) return;
  await admin.from("jobs").insert({
    organization_id: job.organizationId,
    episode_id: null,
    shot_id: null,
    stage: "style",
    balance_kind: "sandbox",
    visual_style_id: job.visualStyleId,
    style_part: part,
    ...jobColumns(patch),
  });
  if (patch.status !== "succeeded" || !patch.output_text) return;
  const path = `${job.organizationId}/${job.visualStyleId}/generated/${part}`;
  const stored = await storePictureBytes(admin, path, patch.output_text);
  if (!stored) return;
  const existing = await admin
    .from("visual_style_references")
    .select("id")
    .eq("style_id", job.visualStyleId)
    .eq("role", part)
    .eq("origin", "generated")
    .maybeSingle();
  if (existing.data && typeof (existing.data as { id?: unknown }).id === "string") {
    await admin
      .from("visual_style_references")
      .update({ storage_path: path, source_url: null, kind: "image" })
      .eq("id", (existing.data as { id: string }).id);
    return;
  }
  await admin.from("visual_style_references").insert({
    style_id: job.visualStyleId,
    organization_id: job.organizationId,
    origin: "generated",
    kind: "image",
    role: part,
    take_note: "",
    leave_note: "",
    rights_confirmed: false,
    source_url: null,
    storage_path: path,
    extract: null,
  });
}

export function styleTextSaved(output: string): StyleDevelopText | null {
  return parseStyleDevelop(output);
}

export async function recordCharacterSheet(job: GrokJob, patch: GrokJobPatch): Promise<boolean> {
  if (patch.status !== "succeeded" || !patch.output_text || !job.assetId || !job.projectId) return false;
  const admin = adminOrNull();
  if (!admin) return false;
  const path = sheetStorageKey({
    organizationId: job.organizationId,
    projectId: job.projectId,
    episodeId: job.episodeId,
    jobId: job.id,
    fileName: sheetFileName,
  });
  const stored = await storePictureBytes(admin, path, patch.output_text, "productions");
  if (!stored) return false;
  const cleared = await admin
    .from("asset_files")
    .update({ approved: false })
    .eq("asset_id", job.assetId)
    .eq("organization_id", job.organizationId);
  if (cleared.error) return false;
  const stale = await admin
    .from("assets")
    .update({ sheet_approved_at: null })
    .eq("id", job.assetId)
    .eq("organization_id", job.organizationId);
  if (stale.error) return false;
  const inserted = await admin.from("asset_files").insert({
    asset_id: job.assetId,
    organization_id: job.organizationId,
    role: "front",
    storage_path: path,
    approved: false,
  });
  return !inserted.error;
}

export async function recordAssetStill(job: GrokJob, patch: GrokJobPatch): Promise<boolean> {
  if (patch.status !== "succeeded" || !patch.output_text || !job.assetId || !job.projectId) return false;
  const admin = adminOrNull();
  if (!admin) return false;
  const path = sheetStorageKey({
    organizationId: job.organizationId,
    projectId: job.projectId,
    episodeId: job.episodeId,
    jobId: job.id,
    fileName: stillFileName,
  });
  const stored = await storePictureBytes(admin, path, patch.output_text, "productions");
  if (!stored) return false;
  const cleared = await admin
    .from("asset_files")
    .update({ approved: false })
    .eq("asset_id", job.assetId)
    .eq("organization_id", job.organizationId)
    .eq("role", "still");
  if (cleared.error) return false;
  const inserted = await admin.from("asset_files").insert({
    asset_id: job.assetId,
    organization_id: job.organizationId,
    role: "still",
    storage_path: path,
    approved: false,
  });
  return !inserted.error;
}
