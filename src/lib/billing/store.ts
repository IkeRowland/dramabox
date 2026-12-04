import { z } from "zod";
import type { OpenPlanGrant, PlanGrant } from "./plan-grant";
import type { OwnSubscription } from "./subscription";
import { createClient } from "../supabase/server";

export type { OwnSubscription };

export class BillingStoreError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "BillingStoreError";
    this.code = code;
  }
}

const knownErrors = [
  "not_authenticated",
  "not_platform_admin",
  "invalid_amount",
  "invalid_currency",
  "invalid_credits",
  "invalid_active",
  "invalid_kind",
  "invalid_balance_kind",
  "blank_reason",
  "blank_operator_reference",
  "pack_not_found",
  "no_organization",
  "invalid_interval",
  "invalid_term",
  "invalid_quantity",
  "grant_not_found",
  "already_withdrawn",
  "forbidden",
] as const;

const amount = z.union([z.string(), z.number()]).transform((value) => String(value));

const packSchema = z.object({
  id: z.string().min(1),
  paystackAmountSubunit: z.number().int().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
  credits: amount,
  active: z.boolean(),
  retiredAt: z.string().nullable().optional(),
});

const ledgerRowSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["grant", "purchase", "debit", "void"]),
  balanceKind: z.enum(["sandbox", "live"]),
  credits: amount,
  reason: z.string().nullable(),
  actorEmail: z.string(),
  paystackReference: z.string().nullable(),
  createdAt: z.string(),
});

const jobRowSchema = z.object({
  id: z.uuid(),
  stage: z.string(),
  status: z.string(),
  balanceKind: z.enum(["sandbox", "live"]),
  amountUsd: z.string().nullable(),
  creditCharge: amount,
  createdAt: z.string(),
});

const billingSchema = z.object({
  ledger: z.array(ledgerRowSchema),
  jobs: z.array(jobRowSchema),
});

export type CreditPack = z.infer<typeof packSchema>;
export type LedgerRow = z.infer<typeof ledgerRowSchema>;
export type BillingJob = z.infer<typeof jobRowSchema>;
export type OrganizationBilling = z.infer<typeof billingSchema>;

function raiseRpc(error: { message: string } | null): void {
  if (!error) return;
  for (const code of knownErrors) {
    if (error.message.includes(code)) throw new BillingStoreError(code);
  }
  throw new BillingStoreError("failed");
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new BillingStoreError("failed");
  return parsed.data;
}

const billingSettingsSchema = z.object({
  monthly_amount_minor: z.number().int().positive(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});

const ownSubscriptionSchema = z.object({
  interval: z.enum(["monthly", "annual"]),
  status: z.enum(["incomplete", "active", "past_due", "cancelled"]),
  current_period_end: z.string().nullable(),
});

export type BillingSettings = {
  monthlyAmountMinor: number;
  currency: string;
};

export async function readBillingSettings(): Promise<BillingSettings | null> {
  const supabase = await createClient();
  const result = await supabase
    .from("billing_settings")
    .select("monthly_amount_minor, currency")
    .eq("singleton", true)
    .maybeSingle();
  raiseRpc(result.error);
  if (!result.data) return null;
  const parsed = billingSettingsSchema.safeParse(result.data);
  if (!parsed.success) throw new BillingStoreError("failed");
  return {
    monthlyAmountMinor: parsed.data.monthly_amount_minor,
    currency: parsed.data.currency,
  };
}

export async function saveBillingSettings(input: {
  monthlyAmountMinor: number;
  currency: string;
}): Promise<void> {
  const supabase = await createClient();
  const result = await supabase.rpc("save_billing_settings", {
    monthly_amount_minor: input.monthlyAmountMinor,
    currency: input.currency,
  });
  raiseRpc(result.error);
}

export async function readOwnSubscription(organizationId: string): Promise<OwnSubscription | null> {
  const supabase = await createClient();
  const result = await supabase
    .from("organization_subscriptions")
    .select("interval, status, current_period_end")
    .eq("organization_id", organizationId)
    .maybeSingle();
  raiseRpc(result.error);
  if (!result.data) return null;
  const parsed = ownSubscriptionSchema.safeParse(result.data);
  if (!parsed.success) throw new BillingStoreError("failed");
  return {
    interval: parsed.data.interval,
    status: parsed.data.status,
    currentPeriodEnd: parsed.data.current_period_end,
  };
}

export async function listCreditPacks(): Promise<CreditPack[]> {
  const supabase = await createClient();
  const result = await supabase.rpc("list_credit_packs");
  raiseRpc(result.error);
  return parse(z.array(packSchema), result.data);
}

export async function saveCreditPack(input: {
  packId: string;
  paystackAmountSubunit: number;
  currency: string;
  credits: number;
  active: boolean;
}): Promise<string> {
  const supabase = await createClient();
  const result = await supabase.rpc("save_credit_pack", {
    pack_id: input.packId,
    paystack_amount_subunit: input.paystackAmountSubunit,
    currency: input.currency,
    credits: input.credits,
    active: input.active,
  });
  raiseRpc(result.error);
  const id = z.string().min(1).safeParse(result.data);
  if (!id.success) throw new BillingStoreError("failed");
  return id.data;
}

export async function retireCreditPack(packId: string): Promise<void> {
  const supabase = await createClient();
  const result = await supabase.rpc("retire_credit_pack", { pack_id: packId });
  raiseRpc(result.error);
}

export async function postCreditAdjustment(input: {
  organizationId: string;
  kind: "grant" | "void";
  balanceKind: "sandbox" | "live";
  credits: number;
  reason: string;
  operatorReference: string;
}): Promise<string> {
  const supabase = await createClient();
  const result = await supabase.rpc("post_credit_adjustment", {
    organization_id: input.organizationId,
    kind: input.kind,
    balance_kind: input.balanceKind,
    credits: input.credits,
    reason: input.reason,
    operator_reference: input.operatorReference,
  });
  raiseRpc(result.error);
  const id = z.uuid().safeParse(result.data);
  if (!id.success) throw new BillingStoreError("failed");
  return id.data;
}

const planGrantSchema = z.object({
  id: z.uuid(),
  planInterval: z.enum(["monthly", "annual"]),
  term: z.enum(["months", "years", "unlimited"]),
  quantity: z.number().int().nullable(),
  endsAt: z.string().nullable(),
  withdrawnAt: z.string().nullable(),
  reason: z.string(),
  createdAt: z.string(),
  open: z.boolean(),
});

const openPlanGrantSchema = z.object({
  id: z.uuid(),
  planInterval: z.enum(["monthly", "annual"]),
  term: z.enum(["months", "years", "unlimited"]),
  quantity: z.number().int().nullable(),
  endsAt: z.string().nullable(),
  reason: z.string(),
});

export async function listOrganizationPlanGrants(organizationId: string): Promise<PlanGrant[]> {
  const supabase = await createClient();
  const result = await supabase.rpc("list_organization_plan_grants", {
    target_organization_id: organizationId,
  });
  raiseRpc(result.error);
  return parse(z.array(planGrantSchema), result.data ?? []);
}

export async function readOpenPlanGrant(organizationId: string): Promise<OpenPlanGrant | null> {
  const supabase = await createClient();
  const result = await supabase.rpc("read_open_plan_grant", {
    target_organization_id: organizationId,
  });
  raiseRpc(result.error);
  if (result.data == null) return null;
  return parse(openPlanGrantSchema, result.data);
}

export async function grantOrganizationPlan(input: {
  organizationId: string;
  planInterval: "monthly" | "annual";
  term: "months" | "years" | "unlimited";
  quantity: number | null;
  reason: string;
}): Promise<string> {
  const supabase = await createClient();
  const result = await supabase.rpc("grant_organization_plan", {
    target_organization_id: input.organizationId,
    plan_interval: input.planInterval,
    term: input.term,
    quantity: input.quantity,
    reason: input.reason,
  });
  raiseRpc(result.error);
  const id = z.uuid().safeParse(result.data);
  if (!id.success) throw new BillingStoreError("failed");
  return id.data;
}

export async function withdrawOrganizationPlan(grantId: string): Promise<void> {
  const supabase = await createClient();
  const result = await supabase.rpc("withdraw_organization_plan", { grant_id: grantId });
  raiseRpc(result.error);
}

export async function readOrganizationBilling(
  organizationId: string,
): Promise<OrganizationBilling> {
  const supabase = await createClient();
  const result = await supabase.rpc("read_organization_billing", {
    target_organization_id: organizationId,
  });
  raiseRpc(result.error);
  return parse(billingSchema, result.data);
}
