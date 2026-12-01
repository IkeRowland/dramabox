import type { ReactNode } from "react";
import type { Episode } from "../../lib/domain/episode";
import type { Job, JobStage, JobStatus, LedgerEntry } from "../../lib/domain/job";
import { available } from "../../lib/ledger/available";
import { createClient } from "../../lib/supabase/server";
import type { StudioStagePath } from "./stage-blocks";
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
    jobs.push({
      id: row.id,
      organizationId: row.organization_id,
      episodeId: row.episode_id,
      shotId: row.shot_id,
      stage: row.stage,
      status: row.status,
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

function formatSandboxSum(sum: number): string {
  if (Number.isInteger(sum)) return String(sum);
  return sum.toString();
}

export async function StudioShell({
  projectId,
  episode,
  stagePath,
  children,
}: {
  projectId: string;
  episode: Episode;
  stagePath: StudioStagePath;
  children: ReactNode;
}) {
  const supabase = await createClient();
  const [ledgerRead, jobsRead] = await Promise.all([
    supabase
      .from("ledger_entries")
      .select(
        "id, organization_id, kind, balance_kind, credits, job_id, paystack_reference, posted",
      )
      .eq("organization_id", episode.organizationId),
    supabase
      .from("jobs")
      .select(
        "id, organization_id, episode_id, shot_id, stage, status, muapi_request_id, amount_usd, credit_charge, balance_kind, output_path, failure_code, failure_reason, provider_billed",
      )
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId)
      .order("created_at", { ascending: false }),
  ]);

  const ledgerEntries = ledgerRead.error
    ? null
    : mapLedger((ledgerRead.data ?? []) as LedgerRow[]);
  const jobs = jobsRead.error ? null : mapJobs((jobsRead.data ?? []) as JobRow[]);
  const sandboxSum = ledgerEntries === null ? null : available(ledgerEntries, "sandbox");
  const creditLine =
    sandboxSum === null || !Number.isFinite(sandboxSum)
      ? "Credits could not be loaded."
      : `Sandbox ${formatSandboxSum(sandboxSum)}`;

  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <StudioTopBar
        projectId={projectId}
        title={episode.title}
        resolution={episode.resolution}
        creditLine={creditLine}
        jobs={jobs ?? []}
        jobsLoadFailed={jobs === null}
      />
      <div className="flex flex-1 flex-col gap-6 px-6 py-6 md:flex-row">
        <StudioRail episodeId={episode.id} stagePath={stagePath} />
        <div className="flex min-w-0 flex-1 flex-col gap-4">{children}</div>
      </div>
    </main>
  );
}
