import { Suspense } from "react";
import { AssetProduction } from "../../../../../components/assets/AssetProduction";
import { BlockedRow } from "../../../../../components/studio/BlockedRow";
import { StudioShell } from "../../../../../components/studio/StudioShell";
import { stageBlocks } from "../../../../../components/studio/stage-blocks";
import { SuspendedAccount } from "../../../../../components/studio/SuspendedAccount";
import type { LinkedAsset } from "../../../../../lib/assets/production";
import type { ExtractKind } from "../../../../../lib/domain/job";
import { isStageBlocked } from "../../../../../lib/studio/frame";
import { createClient } from "../../../../../lib/supabase/server";
import { EpisodeNotFound } from "../episode-not-found";
import { loadEpisode } from "../load-episode";

const extractKinds: readonly ExtractKind[] = ["character", "scene", "prop"];

function isExtractKind(value: unknown): value is ExtractKind {
  return value === "character" || value === "scene" || value === "prop";
}

function stringFacts(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const facts: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") facts[key] = item;
  }
  return facts;
}

function firstRecord(value: unknown): Record<string, unknown> | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  return row as Record<string, unknown>;
}

function mapLinked(rows: unknown, organizationId: string, projectId: string): LinkedAsset[] {
  if (!Array.isArray(rows)) return [];
  const linked: LinkedAsset[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const asset = firstRecord((row as { assets?: unknown }).assets);
    if (!asset) continue;
    if (asset.organization_id !== organizationId || asset.project_id !== projectId) continue;
    if (asset.deleted_at != null) continue;
    if (!isExtractKind(asset.kind) || typeof asset.id !== "string" || typeof asset.name !== "string") continue;
    linked.push({
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      facts: stringFacts(asset.facts),
      prompt: typeof asset.prompt === "string" ? asset.prompt : "",
    });
  }
  linked.sort((left, right) => {
    if (left.name < right.name) return -1;
    if (right.name < left.name) return 1;
    return 0;
  });
  return linked;
}

function mapExtractJobs(rows: unknown): {
  openKinds: ExtractKind[];
  contradictions: Partial<Record<ExtractKind, string>>;
} {
  const open = new Set<ExtractKind>();
  const newest = new Map<ExtractKind, { at: string; reason: string }>();
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const record = row as {
        extract_kind?: unknown;
        status?: unknown;
        failure_reason?: unknown;
        created_at?: unknown;
      };
      if (!isExtractKind(record.extract_kind)) continue;
      if (record.status === "queued" || record.status === "running") open.add(record.extract_kind);
      if (
        typeof record.failure_reason !== "string" ||
        !record.failure_reason.startsWith("This extraction contradicts")
      ) {
        continue;
      }
      const at = typeof record.created_at === "string" ? record.created_at : "";
      const current = newest.get(record.extract_kind);
      if (!current || current.at < at) {
        newest.set(record.extract_kind, { at, reason: record.failure_reason });
      }
    }
  }
  const contradictions: Partial<Record<ExtractKind, string>> = {};
  for (const kind of extractKinds) {
    const stored = newest.get(kind);
    if (stored) contradictions[kind] = stored.reason;
  }
  return { openKinds: extractKinds.filter((kind) => open.has(kind)), contradictions };
}

function mapOpenPromptIds(rows: unknown): string[] {
  if (!Array.isArray(rows)) return [];
  const ids: string[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as { asset_id?: unknown; status?: unknown };
    if (typeof record.asset_id !== "string") continue;
    if (record.status === "queued" || record.status === "running") ids.push(record.asset_id);
  }
  return ids;
}

export default function AssetsPage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm">Loading episode…</p>}>
      <AssetsStage params={params} />
    </Suspense>
  );
}

async function AssetsStage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  const { episodeId } = await params;
  const loaded = await loadEpisode(episodeId);
  if (loaded === "suspended") return <SuspendedAccount />;
  if (!loaded) return <EpisodeNotFound />;

  const episode = loaded.episode;
  const blocked = isStageBlocked("assets", {
    rawText: episode.rawText,
    scriptLockedAt: episode.scriptLockedAt,
    status: episode.status,
  });
  const block = stageBlocks.assets;
  let assets: LinkedAsset[] = [];
  let openKinds: ExtractKind[] = [];
  let openPromptIds: string[] = [];
  let contradictions: Partial<Record<ExtractKind, string>> = {};
  if (!blocked) {
    const supabase = await createClient();
    const linked = await supabase
      .from("episode_assets")
      .select("asset_id, assets(id, project_id, organization_id, kind, name, facts, prompt, deleted_at)")
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId);
    if (!linked.error) {
      assets = mapLinked(linked.data, episode.organizationId, loaded.season.projectId);
    }
    const jobs = await supabase
      .from("jobs")
      .select("extract_kind, status, failure_reason, created_at")
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId)
      .eq("stage", "extract");
    if (!jobs.error) {
      const mapped = mapExtractJobs(jobs.data);
      openKinds = mapped.openKinds;
      contradictions = mapped.contradictions;
    }
    const promptJobs = await supabase
      .from("jobs")
      .select("asset_id, status")
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId)
      .eq("stage", "prompt");
    if (!promptJobs.error) {
      openPromptIds = mapOpenPromptIds(promptJobs.data);
    }
  }
  return (
    <StudioShell
      projectId={loaded.season.projectId}
      episode={episode}
      stagePath="/assets"
    >
      <AssetProduction
        scriptLocked={!blocked}
        projectId={loaded.season.projectId}
        episodeId={episode.id}
        assets={assets}
        openKinds={openKinds}
        openPromptIds={openPromptIds}
        contradictions={contradictions}
      >
        {blocked ? (
          <BlockedRow
            reason={block.reason}
            href={`/episodes/${episode.id}${block.path}`}
            linkLabel={block.linkLabel}
          />
        ) : null}
      </AssetProduction>
    </StudioShell>
  );
}
