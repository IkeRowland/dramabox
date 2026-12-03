import { z } from "zod";
import { createClient } from "../supabase/server";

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
