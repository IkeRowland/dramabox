export type JobStage =
  | "rewrite" | "extract" | "sheet" | "still" | "motion"
  | "video" | "voice" | "lipsync" | "ingest" | "merge" | "prompt" | "storyboard" | "beats";

export type JobStatus =
  | "queued" | "running" | "succeeded" | "failed" | "blocked" | "recoverable";

export type ExtractKind = "character" | "scene" | "prop";

export interface Job {
  id: string;
  organizationId: string;
  episodeId: string | null;
  shotId: string | null;
  assetId: string | null;
  stage: JobStage;
  status: JobStatus;
  extractKind: ExtractKind | null;
  muapiRequestId: string | null;
  amountUsd: number | null;
  creditCharge: number;
  balanceKind: "sandbox" | "live";
  outputPath: string | null;
  failureCode: string | null;
  failureReason: string | null;
  providerBilled: boolean;
  createdAt?: string;
  grokPhase?: "thinking" | "writing" | null;
}

export interface LedgerEntry {
  id: string;
  organizationId: string;
  kind: "grant" | "purchase" | "debit" | "void";
  balanceKind: "sandbox" | "live";
  credits: number;
  jobId: string | null;
  paystackReference: string | null;
  posted: boolean;
}
