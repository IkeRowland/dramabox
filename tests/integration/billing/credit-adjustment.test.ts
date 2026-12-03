import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";

const requiredEnv = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "STORY_ORG_OWNER_EMAIL",
  "STORY_ORG_OWNER_PASSWORD",
  "STORY_ORG_MEMBER_EMAIL",
  "STORY_ORG_MEMBER_PASSWORD",
  "STORY_ORG_OTHER_EMAIL",
  "STORY_ORG_OTHER_PASSWORD",
] as const;

type RequiredEnv = (typeof requiredEnv)[number];

const voidReference = "story-1-19-void-retry";
const voidReason = "Story 1.19 duplicate void proof";

function readLocalEnvFile(): Record<string, string> {
  const path = resolve(process.cwd(), ".env.local");
  if (!existsSync(path)) return {};

  const values: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function loadRequiredEnv(): { values: Record<RequiredEnv, string>; missing: RequiredEnv[] } {
  const file = readLocalEnvFile();
  const values = {} as Record<RequiredEnv, string>;
  const missing: RequiredEnv[] = [];

  for (const name of requiredEnv) {
    const value = process.env[name] || file[name];
    if (!value) {
      missing.push(name);
      continue;
    }
    values[name] = value;
  }

  return { values, missing };
}

const { values: env, missing } = loadRequiredEnv();

if (missing.length > 0) {
  console.log(`credit adjustment test skipped; missing hosted credentials: ${missing.join(", ")}`);
}

async function signIn(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(error?.message ?? "Sign-in failed");
  return client;
}

function denied(message: string | undefined): boolean {
  return /permission denied|row-level security/i.test(message ?? "");
}

async function organizationId(client: SupabaseClient): Promise<string> {
  const { data, error } = await client.from("organizations").select("id");
  if (error) throw new Error(error.message);
  const ids = ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
  if (ids.length !== 1) throw new Error("Expected one organization for this account");
  return ids[0];
}

async function ledgerCount(client: SupabaseClient, organizationId: string): Promise<number> {
  const result = await client
    .from("ledger_entries")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId);
  if (result.error) throw new Error(result.error.message);
  return result.count ?? 0;
}

test.skipIf(missing.length > 0)(
  "a member cannot adjust credits or update packs, and retiring a pack leaves the ledger",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);
    const orgId = await organizationId(owner);

    const admin = await owner.rpc("is_platform_admin");
    expect(admin.error).toBeNull();
    expect(admin.data).toBe(true);

    const billing = await owner.rpc("read_organization_billing", {
      target_organization_id: orgId,
    });
    expect(billing.error).toBeNull();
    expect(billing.data).toEqual(
      expect.objectContaining({
        ledger: expect.any(Array),
        jobs: expect.any(Array),
      }),
    );

    const memberBilling = await member.rpc("read_organization_billing", {
      target_organization_id: orgId,
    });
    expect(memberBilling.error?.message ?? "").toContain("not_platform_admin");

    const memberCatalog = await member.rpc("list_credit_packs");
    expect(memberCatalog.error?.message ?? "").toContain("not_platform_admin");

    const before = await ledgerCount(owner, orgId);
    const saved = await owner.rpc("save_credit_pack", {
      pack_id: "",
      paystack_amount_subunit: 500000,
      currency: "NGN",
      credits: 100,
      active: true,
    });
    expect(saved.error).toBeNull();
    const packId = saved.data;
    expect(packId).toEqual(expect.any(String));

    const visible = await member.rpc("list_active_credit_packs");
    expect(visible.error).toBeNull();
    expect(JSON.stringify(visible.data)).toContain(String(packId));

    const retired = await owner.rpc("retire_credit_pack", { pack_id: packId });
    expect(retired.error).toBeNull();
    expect(await ledgerCount(owner, orgId)).toBe(before);

    const hidden = await member.rpc("list_active_credit_packs");
    expect(hidden.error).toBeNull();
    expect(JSON.stringify(hidden.data)).not.toContain(String(packId));

    const listed = await owner.rpc("list_credit_packs");
    expect(listed.error).toBeNull();
    const packs = listed.data as Array<{ id: string; active: boolean }>;
    expect(packs.find((pack) => pack.id === packId)?.active).toBe(false);

    const updated = await member.from("credit_packs").update({ credits: 1 }).eq("id", packId);
    expect(updated.error).toBeTruthy();
    expect(denied(updated.error?.message)).toBe(true);

    const inserted = await member.from("credit_packs").insert({
      id: "member-denied-pack",
      paystack_amount_subunit: 100,
      currency: "NGN",
      credits: 1,
    });
    expect(inserted.error).toBeTruthy();
    expect(denied(inserted.error?.message)).toBe(true);

    const removed = await member.from("credit_packs").delete().eq("id", packId);
    expect(removed.error).toBeTruthy();
    expect(denied(removed.error?.message)).toBe(true);

    const memberSave = await member.rpc("save_credit_pack", {
      pack_id: "",
      paystack_amount_subunit: 100,
      currency: "NGN",
      credits: 1,
      active: true,
    });
    expect(memberSave.error).toBeTruthy();
    expect(memberSave.error?.message).toContain("not_platform_admin");

    const memberAdjust = await member.rpc("post_credit_adjustment", {
      organization_id: orgId,
      kind: "void",
      balance_kind: "sandbox",
      credits: 1,
      reason: "Member attempt",
      operator_reference: "story-1-19-member-denied",
    });
    expect(memberAdjust.error).toBeTruthy();
    expect(memberAdjust.error?.message).toContain("not_platform_admin");

    const memberRows = await owner
      .from("ledger_entries")
      .select("id")
      .eq("operator_reference", "story-1-19-member-denied");
    expect(memberRows.error).toBeNull();
    expect(memberRows.data).toEqual([]);

    const purchase = await owner.rpc("post_credit_adjustment", {
      organization_id: orgId,
      kind: "purchase",
      balance_kind: "sandbox",
      credits: 1,
      reason: "Not a sale",
      operator_reference: "story-1-19-purchase-rejected",
    });
    expect(purchase.error).toBeTruthy();
    expect(purchase.error?.message).toContain("invalid_kind");

    const blank = await owner.rpc("post_credit_adjustment", {
      organization_id: orgId,
      kind: "void",
      balance_kind: "sandbox",
      credits: 1,
      reason: "   ",
      operator_reference: "story-1-19-blank-reason",
    });
    expect(blank.error).toBeTruthy();
    expect(blank.error?.message).toContain("blank_reason");
  },
  30_000,
);

test.skipIf(missing.length > 0)(
  "a second void with the same operator reference posts one ledger row",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const other = await signIn(env.STORY_ORG_OTHER_EMAIL, env.STORY_ORG_OTHER_PASSWORD);
    const orgId = await organizationId(other);
    const ownerOrgId = await organizationId(owner);
    expect(orgId).not.toBe(ownerOrgId);
    const ownerLedgerBefore = await ledgerCount(owner, ownerOrgId);

    const first = await owner.rpc("post_credit_adjustment", {
      organization_id: orgId,
      kind: "void",
      balance_kind: "sandbox",
      credits: 1,
      reason: voidReason,
      operator_reference: voidReference,
    });
    expect(first.error).toBeNull();
    expect(first.data).toEqual(expect.any(String));

    const rowsAfterFirst = await other
      .from("ledger_entries")
      .select("id, kind, operator_reference, paystack_reference")
      .eq("operator_reference", voidReference);
    expect(rowsAfterFirst.error).toBeNull();
    expect(rowsAfterFirst.data).toHaveLength(1);

    const second = await owner.rpc("post_credit_adjustment", {
      organization_id: orgId,
      kind: "void",
      balance_kind: "sandbox",
      credits: 1,
      reason: voidReason,
      operator_reference: voidReference,
    });
    expect(second.error).toBeNull();
    expect(second.data).toBe(first.data);

    const rows = await other
      .from("ledger_entries")
      .select("id, kind, balance_kind, paystack_reference, reason")
      .eq("operator_reference", voidReference);
    expect(rows.error).toBeNull();
    expect(rows.data).toEqual([
      {
        id: first.data,
        kind: "void",
        balance_kind: "sandbox",
        paystack_reference: null,
        reason: voidReason,
      },
    ]);

    const audit = await owner
      .from("audit_events")
      .select("id, action, target_id")
      .eq("action", "credit.adjust")
      .eq("target_id", orgId)
      .ilike("summary", `%${voidReason}%`);
    expect(audit.error).toBeNull();
    expect(audit.data).toHaveLength(1);
    expect(await ledgerCount(owner, ownerOrgId)).toBe(ownerLedgerBefore);
  },
  30_000,
);
