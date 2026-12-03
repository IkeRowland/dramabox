export const organizationExportHeader =
  "record,id,organization_id,job_id,created_at,updated_at,amount_usd,credits,balance_kind,status,stage,kind,posted,reason";

export type ExportJobRow = {
  id: string;
  organizationId: string;
  createdAt: string;
  updatedAt: string;
  amountUsd: string | null;
  credits: string;
  balanceKind: string;
  status: string;
  stage: string;
  reason: string | null;
};

export type ExportLedgerRow = {
  id: string;
  organizationId: string;
  jobId: string | null;
  createdAt: string;
  credits: string;
  balanceKind: string;
  kind: string;
  posted: boolean;
  reason: string | null;
};

function cell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(safe)) return `"${safe.replaceAll('"', '""')}"`;
  return safe;
}

function line(values: readonly string[]): string {
  return values.map(cell).join(",");
}

export function organizationExportCsv(input: {
  jobs: readonly ExportJobRow[];
  ledger: readonly ExportLedgerRow[];
}): string {
  const rows = [organizationExportHeader];
  for (const job of input.jobs) {
    rows.push(
      line([
        "job",
        job.id,
        job.organizationId,
        "",
        job.createdAt,
        job.updatedAt,
        job.amountUsd ?? "",
        job.credits,
        job.balanceKind,
        job.status,
        job.stage,
        "",
        "",
        job.reason ?? "",
      ]),
    );
  }
  for (const entry of input.ledger) {
    rows.push(
      line([
        "ledger",
        entry.id,
        entry.organizationId,
        entry.jobId ?? "",
        entry.createdAt,
        "",
        "",
        entry.credits,
        entry.balanceKind,
        entry.posted ? "posted" : "unposted",
        "",
        entry.kind,
        entry.posted ? "true" : "false",
        entry.reason ?? "",
      ]),
    );
  }
  return `${rows.join("\n")}\n`;
}
