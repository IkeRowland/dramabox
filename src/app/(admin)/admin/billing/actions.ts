"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  BillingStoreError,
  grantOrganizationPlan,
  postCreditAdjustment,
  retireCreditPack,
  saveBillingSettings,
  saveCreditPack,
  withdrawOrganizationPlan,
} from "../../../../lib/billing/store";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";

export type BillingActionState = {
  message: string;
} | null;

const initialFailure = "That action could not be completed.";

const saveSchema = z.strictObject({
  packId: z.string().trim().max(80),
  paystackAmountSubunit: z.number().int().positive().max(999_999_999),
  currency: z.string().regex(/^[A-Z]{3}$/),
  credits: z.number().positive().max(99_999_999),
  active: z.boolean(),
});

const adjustSchema = z.strictObject({
  organizationId: z.uuid(),
  kind: z.enum(["grant", "void"]),
  balanceKind: z.enum(["sandbox", "live"]),
  credits: z.number().positive().max(99_999_999),
  reason: z.string().trim().min(1).max(500),
  operatorReference: z.string().trim().min(8).max(160),
});

function failure(error: unknown): BillingActionState {
  if (error instanceof ApiError && error.code === "unauthenticated") {
    return { message: "You need to sign in." };
  }
  if (error instanceof ApiError) return { message: "You are not a super admin." };
  if (error instanceof BillingStoreError) return { message: storeMessage(error.code) };
  return { message: initialFailure };
}

function storeMessage(code: string): string {
  if (code === "not_authenticated") return "You need to sign in.";
  if (code === "not_platform_admin") return "You are not a super admin.";
  if (code === "invalid_amount") return "Enter a price in subunits above zero.";
  if (code === "invalid_currency") return "Enter a 3-letter currency.";
  if (code === "invalid_credits") return "Enter a credit amount above zero.";
  if (code === "invalid_active") return "Choose whether the pack is active.";
  if (code === "pack_not_found") return "That pack could not be found.";
  if (code === "invalid_kind") return "Choose grant or void.";
  if (code === "invalid_balance_kind") return "Choose sandbox or live.";
  if (code === "blank_reason") return "Enter a reason.";
  if (code === "blank_operator_reference") return "That adjustment could not be posted.";
  if (code === "no_organization") return "That organization could not be found.";
  if (code === "invalid_interval") return "Choose monthly or annual.";
  if (code === "invalid_term") return "Choose months, years, or unlimited.";
  if (code === "invalid_quantity") return "Enter a number of months or years.";
  if (code === "grant_not_found") return "That grant could not be found.";
  if (code === "already_withdrawn") return "That grant is already withdrawn.";
  return initialFailure;
}

function readText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

async function actor(): Promise<BillingActionState | null> {
  try {
    await requirePlatformAdmin();
    return null;
  } catch (error) {
    return failure(error);
  }
}

export async function savePack(
  _previous: BillingActionState,
  formData: FormData,
): Promise<BillingActionState> {
  const denied = await actor();
  if (denied) return denied;

  const intent = readText(formData, "intent");
  if (intent === "retire") {
    const packId = readText(formData, "packId");
    if (packId === "") return { message: "That pack could not be found." };
    try {
      await retireCreditPack(packId);
      revalidatePath("/admin/billing");
      return { message: "Retired the pack. Ledger rows already posted are unchanged." };
    } catch (error) {
      return failure(error);
    }
  }

  if (intent !== "save") return { message: initialFailure };

  const amountRaw = readText(formData, "paystackAmountSubunit");
  if (!/^\d+$/.test(amountRaw)) return { message: "Enter a price in subunits above zero." };
  const creditsRaw = readText(formData, "credits");
  if (!/^\d+(\.\d+)?$/.test(creditsRaw)) return { message: "Enter a credit amount above zero." };

  const parsed = saveSchema.safeParse({
    packId: readText(formData, "packId"),
    paystackAmountSubunit: Number(amountRaw),
    currency: readText(formData, "currency").toUpperCase(),
    credits: Number(creditsRaw),
    active: formData.get("active") === "on",
  });
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path[0]);
    if (fields.includes("paystackAmountSubunit")) return { message: "Enter a price in subunits above zero." };
    if (fields.includes("currency")) return { message: "Enter a 3-letter currency." };
    if (fields.includes("credits")) return { message: "Enter a credit amount above zero." };
    return { message: initialFailure };
  }

  try {
    await saveCreditPack(parsed.data);
    revalidatePath("/admin/billing");
    return {
      message: parsed.data.active
        ? "Saved the pack."
        : "Retired the pack. Ledger rows already posted are unchanged.",
    };
  } catch (error) {
    return failure(error);
  }
}

export async function saveMonthlyPrice(
  _previous: BillingActionState,
  formData: FormData,
): Promise<BillingActionState> {
  const denied = await actor();
  if (denied) return denied;

  const amountRaw = readText(formData, "monthlyAmountMinor");
  if (!/^\d+$/.test(amountRaw)) return { message: "Enter a price in subunits above zero." };
  const parsed = z
    .strictObject({
      monthlyAmountMinor: z.number().int().positive().max(999_999_999),
      currency: z.string().regex(/^[A-Z]{3}$/),
    })
    .safeParse({
      monthlyAmountMinor: Number(amountRaw),
      currency: readText(formData, "currency").toUpperCase(),
    });
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path[0]);
    if (fields.includes("monthlyAmountMinor")) return { message: "Enter a price in subunits above zero." };
    if (fields.includes("currency")) return { message: "Enter a 3-letter currency." };
    return { message: initialFailure };
  }

  try {
    await saveBillingSettings(parsed.data);
    revalidatePath("/admin/billing");
    revalidatePath("/settings");
    return { message: "Saved the monthly price. The annual charge is that amount times ten." };
  } catch (error) {
    return failure(error);
  }
}

export async function postAdjustment(
  _previous: BillingActionState,
  formData: FormData,
): Promise<BillingActionState> {
  const denied = await actor();
  if (denied) return denied;

  const creditsRaw = readText(formData, "credits");
  if (!/^\d+(\.\d+)?$/.test(creditsRaw)) return { message: "Enter a credit amount above zero." };

  const parsed = adjustSchema.safeParse({
    organizationId: readText(formData, "organizationId"),
    kind: readText(formData, "kind"),
    balanceKind: readText(formData, "balanceKind"),
    credits: Number(creditsRaw),
    reason: readText(formData, "reason"),
    operatorReference: readText(formData, "operatorReference"),
  });
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path[0]);
    if (fields.includes("kind")) return { message: "Choose grant or void." };
    if (fields.includes("balanceKind")) return { message: "Choose sandbox or live." };
    if (fields.includes("credits")) return { message: "Enter a credit amount above zero." };
    if (fields.includes("reason")) return { message: "Enter a reason." };
    if (fields.includes("organizationId")) return { message: "That organization could not be found." };
    return { message: initialFailure };
  }

  try {
    await postCreditAdjustment(parsed.data);
    revalidatePath(`/admin/accounts/organizations/${parsed.data.organizationId}`);
    return { message: "Posted the adjustment. The balance is the ledger sum." };
  } catch (error) {
    return failure(error);
  }
}

const grantSchema = z
  .strictObject({
    organizationId: z.uuid(),
    planInterval: z.enum(["monthly", "annual"]),
    term: z.enum(["months", "years", "unlimited"]),
    quantity: z.number().int().positive().max(120).nullable(),
    reason: z.string().trim().min(1).max(500),
  })
  .refine((value) => {
    if (value.term === "unlimited") return value.quantity === null;
    if (value.quantity == null) return false;
    return value.term === "years" ? value.quantity <= 50 : value.quantity <= 120;
  });

export async function grantPlan(
  _previous: BillingActionState,
  formData: FormData,
): Promise<BillingActionState> {
  const denied = await actor();
  if (denied) return denied;

  const term = readText(formData, "term");
  const quantityRaw = readText(formData, "quantity");
  const unlimited = term === "unlimited";
  if (!unlimited && !/^\d+$/.test(quantityRaw)) {
    return { message: "Enter a number of months or years." };
  }

  const parsed = grantSchema.safeParse({
    organizationId: readText(formData, "organizationId"),
    planInterval: readText(formData, "planInterval"),
    term,
    quantity: unlimited ? null : Number(quantityRaw),
    reason: readText(formData, "reason"),
  });
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => String(issue.path[0] ?? ""));
    if (fields.includes("planInterval")) return { message: "Choose monthly or annual." };
    if (fields.includes("term") || fields.length === 0) return { message: "Choose months, years, or unlimited." };
    if (fields.includes("quantity")) return { message: "Enter a number of months or years." };
    if (fields.includes("reason")) return { message: "Enter a reason." };
    if (fields.includes("organizationId")) return { message: "That organization could not be found." };
    return { message: "Enter a number of months or years." };
  }

  try {
    await grantOrganizationPlan(parsed.data);
    revalidatePath(`/admin/accounts/organizations/${parsed.data.organizationId}`);
    revalidatePath("/settings");
    const length =
      parsed.data.term === "unlimited"
        ? "unlimited"
        : `${parsed.data.quantity} ${parsed.data.term}`;
    return { message: `Granted the ${parsed.data.planInterval} plan for ${length}.` };
  } catch (error) {
    return failure(error);
  }
}

export async function withdrawPlan(
  _previous: BillingActionState,
  formData: FormData,
): Promise<BillingActionState> {
  const denied = await actor();
  if (denied) return denied;

  const grantId = readText(formData, "grantId");
  const organizationId = readText(formData, "organizationId");
  if (!z.uuid().safeParse(grantId).success) return { message: "That grant could not be found." };
  if (!z.uuid().safeParse(organizationId).success) return { message: "That organization could not be found." };

  try {
    await withdrawOrganizationPlan(grantId);
    revalidatePath(`/admin/accounts/organizations/${organizationId}`);
    revalidatePath("/settings");
    return { message: "Withdrew the grant." };
  } catch (error) {
    return failure(error);
  }
}
