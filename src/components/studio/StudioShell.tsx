import type { ReactNode } from "react";
import type { Episode } from "../../lib/domain/episode";
import type { ExtractKind, Job, JobStage, JobStatus, LedgerEntry } from "../../lib/domain/job";
import { available } from "../../lib/ledger/available";
import {
  byNewest,
  episodePillLabel,
  isLastEpisode,
  phaseLabel,
  sandboxPillLabel,
  studioCountLine,
  type FrameStagePath,
} from "../../lib/studio/frame";
import { liveGenerationPausedMessage } from "../../lib/jobs/live-enqueue";
import { studioModelNames, type StudioRouteName } from "../../lib/models/rules";
import { createClient } from "../../lib/supabase/server";
import { JobRefresh } from "./JobRefresh";
import { SeasonEnding } from "./SeasonEnding";
import { StudioRail } from "./StudioRail";
import { StudioTopBar } from "./StudioTopBar";

const jobStages: readonly JobStage[] = [
  "rewrite",
  "extract",
  "sheet",
  "still",
  "motion",
  "video",
  "voice",
  "lipsync",
  "ingest",
  "merge",
  "prompt",
  "storyboard",
  "beats",
];

const jobStatuses: readonly JobStatus[] = [
  "queued",
  "running",
  "succeeded",
  "failed",
  "blocked",
  "recoverable",
];

type LedgerRow = {
  id: string;
  organization_id: string;
  kind: string;
  balance_kind: string;
  credits: unknown;
  job_id: string | null;
  paystack_reference: string | null;
  posted: boolean;
};

type JobRow = {
  id: string;
  organization_id: string;
  episode_id: string | null;
  shot_id: string | null;
  stage: string;
  status: string;
  muapi_request_id: string | null;
  amount_usd: unknown;
  credit_charge: unknown;
  balance_kind: string;
  output_path: string | null;
  failure_code: string | null;
  failure_reason: string | null;
  provider_billed: boolean;
  extract_kind: string | null;
  asset_id: unknown;
  created_at: string;
};

function isJobStage(value: string): value is JobStage {
  return jobStages.includes(value as JobStage);
}

function isJobStatus(value: string): value is JobStatus {
  return jobStatuses.includes(value as JobStatus);
}

function isLedgerKind(value: string): value is LedgerEntry["kind"] {
  return value === "grant" || value === "purchase" || value === "debit" || value === "void";
}

function isBalanceKind(value: string): value is LedgerEntry["balanceKind"] {
  return value === "sandbox" || value === "live";
}

function isExtractKind(value: string): value is ExtractKind {
  return value === "character" || value === "scene" || value === "prop";
}

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function mapLedger(rows: LedgerRow[]): LedgerEntry[] | null {
  const entries: LedgerEntry[] = [];
  for (const row of rows) {
    if (!isLedgerKind(row.kind) || !isBalanceKind(row.balance_kind)) return null;
    const credits = finiteNumber(row.credits);
    if (credits === null || typeof row.posted !== "boolean") return null;
    entries.push({
      id: row.id,
      organizationId: row.organization_id,
      kind: row.kind,
      balanceKind: row.balance_kind,
      credits,
      jobId: row.job_id,
      paystackReference: row.paystack_reference,
      posted: row.posted,
    });
  }
  return entries;
}

type CatalogEmbed = {
  display_name?: unknown;
  retired_at?: unknown;
};

function routeNames(rows: unknown): StudioRouteName[] {
  if (!Array.isArray(rows)) return [];
  const names: StudioRouteName[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as {
      stage?: unknown;
      tier?: unknown;
      model_catalog?: CatalogEmbed | CatalogEmbed[] | null;
    };
    if (typeof record.stage !== "string" || typeof record.tier !== "string") continue;
    const embedded = Array.isArray(record.model_catalog) ? record.model_catalog[0] : record.model_catalog;
    names.push({
      stage: record.stage,
      tier: record.tier,
      displayName: embedded && typeof embedded.display_name === "string" ? embedded.display_name : null,
      retired: Boolean(embedded && typeof embedded.retired_at === "string"),
    });
  }
  return names;
}

function mapJobs(rows: JobRow[]): Job[] | null {
  const jobs: Job[] = [];
  for (const row of rows) {
    if (!isJobStage(row.stage) || !isJobStatus(row.status) || !isBalanceKind(row.balance_kind)) {
      return null;
    }
    const creditCharge = finiteNumber(row.credit_charge);
    if (creditCharge === null || typeof row.provider_billed !== "boolean") return null;
    const amountUsd = row.amount_usd === null ? null : finiteNumber(row.amount_usd);
    if (row.amount_usd !== null && amountUsd === null) return null;
    let extractKind: ExtractKind | null = null;
    if (row.extract_kind == null) {
      extractKind = null;
    } else if (typeof row.extract_kind === "string" && isExtractKind(row.extract_kind)) {
      extractKind = row.extract_kind;
    } else {
      return null;
    }
    let assetId: string | null = null;
    if (row.asset_id == null) {
      assetId = null;
    } else if (typeof row.asset_id === "string") {
      assetId = row.asset_id;
    } else {
      return null;
    }
    jobs.push({
      id: row.id,
      organizationId: row.organization_id,
      episodeId: row.episode_id,
      shotId: row.shot_id,
      assetId,
      stage: row.stage,
      status: row.status,
      extractKind,
      muapiRequestId: row.muapi_request_id,
      amountUsd,
      creditCharge,
      balanceKind: row.balance_kind,
      outputPath: row.output_path,
      failureCode: row.failure_code,
      failureReason: row.failure_reason,
      providerBilled: row.provider_billed,
    });
  }
  return jobs;
}

export async function StudioShell({
  projectId,
  episode,
  stagePath,
  children,
}: {
  projectId: string;
  episode: Episode;
  stagePath: FrameStagePath;
  children: ReactNode;
}) {
  const supabase = await createClient();
  const [ledgerRead, jobsRead, episodeCountRead, boundaryRead, maxPositionRead, routeRead, pauseRead] =
    await Promise.all([
    supabase
      .from("ledger_entries")
      .select(
        "id, organization_id, kind, balance_kind, credits, job_id, paystack_reference, posted",
      )
      .eq("organization_id", episode.organizationId),
    supabase
      .from("jobs")
      .select(
        "id, organization_id, episode_id, shot_id, stage, status, muapi_request_id, amount_usd, credit_charge, balance_kind, output_path, failure_code, failure_reason, provider_billed, extract_kind, asset_id, created_at",
      )
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId)
      .order("created_at", { ascending: false }),
    supabase
      .from("episodes")
      .select("id", { count: "exact", head: true })
      .eq("season_id", episode.seasonId)
      .eq("organization_id", episode.organizationId),
    supabase
      .from("seasons")
      .select("boundary, world_rules")
      .eq("id", episode.seasonId)
      .eq("organization_id", episode.organizationId)
      .maybeSingle(),
    supabase
      .from("episodes")
      .select("position")
      .eq("season_id", episode.seasonId)
      .eq("organization_id", episode.organizationId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("task_routes")
      .select("stage, tier, model_catalog!task_routes_model_id_fkey(display_name, retired_at)"),
    supabase.rpc("live_generation_paused"),
  ]);

  const ledgerEntries = ledgerRead.error
    ? null
    : mapLedger((ledgerRead.data ?? []) as LedgerRow[]);
  const orderedJobRows = jobsRead.error
    ? null
    : byNewest(
        ((jobsRead.data ?? []) as JobRow[]).map((row) => ({
          ...row,
          createdAt: typeof row.created_at === "string" ? row.created_at : "",
        })),
      );
  const jobs = orderedJobRows === null ? null : mapJobs(orderedJobRows);
  const sandboxSum = ledgerEntries === null ? null : available(ledgerEntries, "sandbox");
  const episodeCount = episodeCountRead.error ? null : episodeCountRead.count;
  const boundaryRow = boundaryRead.data as { boundary?: unknown; world_rules?: unknown } | null;
  const seasonBoundary =
    boundaryRead.error || !boundaryRow || typeof boundaryRow.boundary !== "string"
      ? null
      : boundaryRow.boundary;
  const seasonWorldRules =
    boundaryRow && typeof boundaryRow.world_rules === "string" ? boundaryRow.world_rules : "";
  const maxPosition = maxPositionRead.error
    ? null
    : finiteNumber((maxPositionRead.data as { position?: unknown } | null)?.position);
  const refreshOpenJobs =
    jobs !== null && jobs.some((job) => job.status === "queued" || job.status === "running");
  const models = studioModelNames(routeRead.error ? [] : routeNames(routeRead.data));
  const livePaused = pauseRead.data === true;

  return (
    <div
      data-studio-shell
      className="fixed inset-0 z-10 flex h-screen max-h-screen w-screen flex-col overflow-hidden bg-canvas"
    >
      {refreshOpenJobs ? <JobRefresh /> : null}
      <StudioTopBar
        projectId={projectId}
        episodeId={episode.id}
        title={episode.title}
        episodeLabel={episodePillLabel(episode.position, episodeCount)}
        phase={phaseLabel(stagePath)}
        countLine={studioCountLine(0, 0)}
        resolution={episode.resolution}
        creditLine={sandboxPillLabel(sandboxSum)}
        jobs={jobs ?? []}
        jobsLoadFailed={jobs === null}
        models={models}
      />
      {livePaused ? (
        <p role="status" className="shrink-0 border-b border-border px-4 py-2 text-sm text-text">
          {liveGenerationPausedMessage}
        </p>
      ) : null}
      {seasonBoundary !== null && isLastEpisode(episode.position, maxPosition) ? (
        <div className="shrink-0 border-b border-border px-4 py-3">
          <SeasonEnding
            episodeId={episode.id}
            boundary={seasonBoundary}
            worldRules={seasonWorldRules}
          />
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1">
        <StudioRail
          episodeId={episode.id}
          stagePath={stagePath}
          rawText={episode.rawText}
          scriptLockedAt={episode.scriptLockedAt}
          status={episode.status}
        />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto p-5">{children}</main>
      </div>
    </div>
  );
}
