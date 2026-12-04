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

type MembershipRow = {
  organization_id: string;
  user_id: string;
  role: string;
};

type JobRow = {
  id: string;
  organization_id: string;
  episode_id: string;
  stage: string;
  status: string;
  amount_usd: number | string;
  credit_charge: number | string;
  output_path: string | null;
  balance_kind: string;
};

type LedgerRow = {
  id: string;
  organization_id: string;
  kind: string;
  balance_kind: string;
  credits: number | string;
  paystack_reference: string | null;
};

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
  console.log(
    `insert job test skipped; missing env: ${missing.join(", ")}`,
  );
}

async function signIn(email: string, password: string): Promise<{
  client: SupabaseClient;
  userId: string;
}> {
  const client = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  );
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (error || !data.user) {
    throw new Error(error?.message ?? "Sign-in failed");
  }
  return { client, userId: data.user.id };
}

async function organizationIds(client: SupabaseClient): Promise<string[]> {
  const { data, error } = await client.from("organizations").select("id");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
}

async function membershipRows(client: SupabaseClient): Promise<MembershipRow[]> {
  const { data, error } = await client
    .from("memberships")
    .select("organization_id, user_id, role");
  if (error) throw new Error(error.message);
  return (data ?? []) as MembershipRow[];
}

async function ensureOrganization(
  client: SupabaseClient,
  name: string,
): Promise<string> {
  const existing = await organizationIds(client);
  if (existing.length > 1) {
    throw new Error("Expected at most one organization for this account");
  }
  if (existing.length === 1) return existing[0];

  const created = await client.rpc("create_organization", { name });
  if (created.error) throw new Error(created.error.message);

  const ids = await organizationIds(client);
  if (ids.length !== 1) {
    throw new Error("Organization was not created");
  }
  return ids[0];
}

function idsOf(rows: Array<{ id: string }> | null): string[] {
  return (rows ?? []).map((row) => row.id);
}

function sandboxAvailable(rows: LedgerRow[]): number {
  return rows.reduce((sum, row) => {
    if (row.balance_kind !== "sandbox") return sum;
    const credits = Number(row.credits);
    if (row.kind === "debit") return sum - credits;
    return sum + credits;
  }, 0);
}

test.skipIf(missing.length > 0)(
  "a member inserts a succeeded job, the other organization cannot see or insert it, and an uncovered hold adds no debit",
  async () => {
    const owner = await signIn(
      env.STORY_ORG_OWNER_EMAIL,
      env.STORY_ORG_OWNER_PASSWORD,
    );
    const other = await signIn(
      env.STORY_ORG_OTHER_EMAIL,
      env.STORY_ORG_OTHER_PASSWORD,
    );
    const member = await signIn(
      env.STORY_ORG_MEMBER_EMAIL,
      env.STORY_ORG_MEMBER_PASSWORD,
    );

    const ownerOrgId = await ensureOrganization(owner.client, "Owner organization");
    const otherOrgId = await ensureOrganization(other.client, "Other organization");
    expect(ownerOrgId).not.toBe(otherOrgId);

    const memberOrgs = await organizationIds(member.client);
    if (memberOrgs.length === 0) {
      const invited = await owner.client.rpc("invite_member", {
        member_email: env.STORY_ORG_MEMBER_EMAIL,
      });
      expect(invited.error).toBeNull();
    }

    const memberOrgIds = await organizationIds(member.client);
    expect(memberOrgIds).toContain(ownerOrgId);
    expect(memberOrgIds).not.toContain(otherOrgId);
    expect(
      (await membershipRows(member.client)).find((row) => row.user_id === member.userId)
        ?.role,
    ).toBe("member");

    const suffix = crypto.randomUUID();
    const styleName = `Ink wash ${suffix}`;
    let styleId = "";
    try {
      const addedStyle = await owner.client.rpc("add_visual_style", {
        name: styleName,
        prompt_fragment: `flat ink wash, no text, ${suffix}`,
      });
      expect(addedStyle.error).toBeNull();
      expect(typeof addedStyle.data).toBe("string");
      styleId = addedStyle.data as string;

      const created = await member.client.rpc("create_project", {
        name: `Story 1.6 ${suffix}`,
        aspect_ratio: "16:9",
        visual_style_id: styleId,
      });
    expect(created.error).toBeNull();
    expect(typeof created.data).toBe("string");
    const projectId = created.data as string;

    const seasonRead = await member.client
      .from("seasons")
      .select("id")
      .eq("project_id", projectId);
    expect(seasonRead.error).toBeNull();
    const seasonId = (seasonRead.data ?? [])[0]?.id;
    expect(typeof seasonId).toBe("string");

    const episodeRead = await member.client
      .from("episodes")
      .select("id, organization_id")
      .eq("season_id", seasonId)
      .order("position", { ascending: true });
    expect(episodeRead.error).toBeNull();
    const episode = (episodeRead.data ?? [])[0] as
      | { id: string; organization_id: string }
      | undefined;
    expect(episode?.organization_id).toBe(ownerOrgId);
    const episodeId = episode?.id;
    expect(typeof episodeId).toBe("string");

    const inserted = await member.client.rpc("insert_job", {
      episode_id: episodeId,
      stage: "rewrite",
      status: "succeeded",
      amount_usd: 0.25,
      credit_charge: 1.5,
      output_path: "sandbox/clip.txt",
    });
    expect(inserted.error).toBeNull();
    expect(typeof inserted.data).toBe("string");
    const jobId = inserted.data as string;

    const jobRead = await member.client
      .from("jobs")
      .select(
        "id, organization_id, episode_id, stage, status, amount_usd, credit_charge, output_path, balance_kind",
      )
      .eq("id", jobId)
      .maybeSingle();
    expect(jobRead.error).toBeNull();
    const job = jobRead.data as JobRow | null;
    expect(job?.organization_id).toBe(ownerOrgId);
    expect(job?.episode_id).toBe(episodeId);
    expect(job?.stage).toBe("rewrite");
    expect(job?.status).toBe("succeeded");
    expect(Number(job?.amount_usd)).toBe(0.25);
    expect(Number(job?.credit_charge)).toBe(1.5);
    expect(job?.output_path).toBe("sandbox/clip.txt");
    expect(job?.balance_kind).toBe("sandbox");

    const otherJobs = await other.client.from("jobs").select("id");
    expect(otherJobs.error).toBeNull();
    expect(idsOf(otherJobs.data as Array<{ id: string }> | null)).not.toContain(jobId);

    const denied = await other.client.rpc("insert_job", {
      episode_id: episodeId,
      stage: "rewrite",
      status: "succeeded",
      amount_usd: 0.25,
      credit_charge: 1.5,
      output_path: "sandbox/clip.txt",
    });
    expect(denied.error).not.toBeNull();

    const stillOne = await member.client
      .from("jobs")
      .select("id")
      .eq("episode_id", episodeId);
    expect(stillOne.error).toBeNull();
    expect(stillOne.data).toHaveLength(1);

    const ledgerRead = await member.client
      .from("ledger_entries")
      .select("id, organization_id, kind, balance_kind, credits, paystack_reference")
      .eq("organization_id", ownerOrgId);
    expect(ledgerRead.error).toBeNull();
    const ledger = (ledgerRead.data ?? []) as LedgerRow[];
    const grants = ledger.filter(
      (row) => row.kind === "grant" && row.balance_kind === "sandbox",
    );
    expect(grants).toHaveLength(1);
    expect(Number(grants[0]?.credits)).toBe(1000);
    expect(grants[0]?.paystack_reference).toBeNull();
    expect(ledger.filter((row) => row.kind === "purchase")).toHaveLength(0);
    expect(sandboxAvailable(ledger)).toBe(1000);

    const otherLedger = await other.client.from("ledger_entries").select("id");
    expect(otherLedger.error).toBeNull();
    expect(idsOf(otherLedger.data as Array<{ id: string }> | null)).not.toContain(
      grants[0]?.id,
    );

    const held = await member.client.rpc("ledger_hold", {
      organization_id: ownerOrgId,
      job_id: jobId,
      credits: 1001,
      balance_kind: "sandbox",
    });
    expect(held.error).not.toBeNull();

    const debits = await member.client
      .from("ledger_entries")
      .select("id")
      .eq("organization_id", ownerOrgId)
      .eq("kind", "debit");
    expect(debits.error).toBeNull();
    expect(debits.data).toHaveLength(0);
    } finally {
      if (styleId !== "") {
        const retired = await owner.client.rpc("retire_visual_style", { style_id: styleId });
        if (retired.error) {
          throw new Error(retired.error.message);
        }
        const activeStyles = await owner.client
          .from("visual_styles")
          .select("id")
          .eq("name", styleName)
          .is("retired_at", null);
        if (activeStyles.error) {
          throw new Error(activeStyles.error.message);
        }
        if ((activeStyles.data ?? []).length > 0) {
          throw new Error(`active style left behind: ${styleName}`);
        }
      }
    }
  },
  60_000,
);
