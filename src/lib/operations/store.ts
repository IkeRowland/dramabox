import { z } from "zod";
import { createClient } from "../supabase/server";
import { knownAuditAction } from "./audit-actions";

export class OperationsStoreError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "OperationsStoreError";
    this.code = code;
  }
}

const knownErrors = [
  "not_authenticated",
  "not_platform_admin",
  "invalid_period",
  "missing_target",
  "job_not_found",
  "no_organization",
] as const;

const amount = z.union([z.string(), z.number()]).transform((value) => String(value));
const nullableAmount = z
  .union([z.string(), z.number(), z.null()])
  .transform((value) => (value === null ? null : String(value)));

const homeSchema = z.object({
  periodStart: z.string(),
  periodEnd: z.string(),
  newUsers: z.number().int(),
  newOrganizations: z.number().int(),
  jobsByStatus: z.object({
    queued: z.number().int(),
    running: z.number().int(),
    succeeded: z.number().int(),
    failed: z.number().int(),
    blocked: z.number().int(),
    recoverable: z.number().int(),
  }),
  providerCost: amount,
  activeMonthlySubscriptions: z.number().int(),
  activeAnnualSubscriptions: z.number().int(),
  feesCollectedMinor: amount,
  feesCurrency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  liveGenerationPaused: z.boolean(),
});

const attentionJobSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  organizationName: z.string(),
  stage: z.string(),
  status: z.enum(["failed", "recoverable"]),
  failureReason: z.string().nullable(),
  providerCost: nullableAmount,
  createdAt: z.string(),
});

const attentionDetailSchema = attentionJobSchema.extend({
  failureCode: z.string().nullable(),
  creditCharge: amount,
  balanceKind: z.enum(["sandbox", "live"]),
  updatedAt: z.string(),
});

const receiptSchema = z.object({
  id: z.uuid(),
  source: z.enum(["muapi", "paystack"]),
  eventType: z.string(),
  verified: z.boolean(),
  receivedAt: z.string(),
});

const auditEventSchema = z.object({
  id: z.uuid(),
  actorUserId: z.uuid(),
  actorEmail: z.string(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  summary: z.string(),
  createdAt: z.string(),
});

const exportOrganizationSchema = z.object({
  organizationId: z.uuid(),
  name: z.string(),
});

const exportJobSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
  amountUsd: nullableAmount,
  credits: amount,
  balanceKind: z.string(),
  status: z.string(),
  stage: z.string(),
  reason: z.string().nullable(),
});

const exportLedgerSchema = z.object({
  id: z.uuid(),
  organizationId: z.uuid(),
  jobId: z.uuid().nullable(),
  createdAt: z.string(),
  credits: amount,
  balanceKind: z.string(),
  kind: z.string(),
  posted: z.boolean(),
  reason: z.string().nullable(),
});

const exportSchema = z.object({
  organizationId: z.uuid(),
  jobs: z.array(exportJobSchema),
  ledger: z.array(exportLedgerSchema),
});

export type OperationsHome = z.infer<typeof homeSchema>;
export type AttentionJob = z.infer<typeof attentionJobSchema>;
export type AttentionJobDetail = z.infer<typeof attentionDetailSchema>;
export type WebhookReceipt = z.infer<typeof receiptSchema>;
export type AuditEventRow = z.infer<typeof auditEventSchema>;
export type ExportOrganization = z.infer<typeof exportOrganizationSchema>;
export type OrganizationExport = z.infer<typeof exportSchema>;

function raiseRpc(error: { message: string } | null): void {
  if (!error) return;
  for (const code of knownErrors) {
    if (error.message.includes(code)) throw new OperationsStoreError(code);
  }
  throw new OperationsStoreError("failed");
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new OperationsStoreError("failed");
  return parsed.data;
}

export async function readOperationsHome(periodStart: string, periodEnd: string): Promise<OperationsHome> {
  const supabase = await createClient();
  const result = await supabase.rpc("read_operations_home", {
    period_start: periodStart,
    period_end: periodEnd,
  });
  raiseRpc(result.error);
  return parse(homeSchema, result.data);
}

export async function listAttentionJobs(): Promise<AttentionJob[]> {
  const supabase = await createClient();
  const result = await supabase.rpc("list_attention_jobs");
  raiseRpc(result.error);
  return parse(z.array(attentionJobSchema), result.data);
}

export async function readAttentionJob(jobId: string): Promise<AttentionJobDetail> {
  const supabase = await createClient();
  const result = await supabase.rpc("read_attention_job", { target_job_id: jobId });
  raiseRpc(result.error);
  return parse(attentionDetailSchema, result.data);
}

export async function listWebhookReceipts(): Promise<WebhookReceipt[]> {
  const supabase = await createClient();
  const result = await supabase.rpc("list_webhook_receipts");
  raiseRpc(result.error);
  return parse(z.array(receiptSchema), result.data);
}

export async function searchAuditEvents(input: {
  actor: string;
  action: string;
  onDate: string;
}): Promise<AuditEventRow[]> {
  const supabase = await createClient();
  const result = await supabase.rpc("search_audit_events", {
    actor: input.actor,
    action: knownAuditAction(input.action) ? input.action : "",
    on_date: input.onDate === "" ? null : input.onDate,
  });
  raiseRpc(result.error);
  return parse(z.array(auditEventSchema), result.data);
}

export async function listExportOrganizations(): Promise<ExportOrganization[]> {
  const supabase = await createClient();
  const result = await supabase.rpc("list_export_organizations");
  raiseRpc(result.error);
  return parse(z.array(exportOrganizationSchema), result.data);
}

export async function exportOrganizationRecords(organizationId: string): Promise<OrganizationExport> {
  const supabase = await createClient();
  const result = await supabase.rpc("export_organization_records", {
    target_organization_id: organizationId,
  });
  raiseRpc(result.error);
  return parse(exportSchema, result.data);
}

export async function setLiveGenerationPaused(paused: boolean): Promise<void> {
  const supabase = await createClient();
  const result = await supabase.rpc("set_live_generation_paused", { paused });
  raiseRpc(result.error);
}
