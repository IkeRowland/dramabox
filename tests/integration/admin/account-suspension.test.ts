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
  console.log(`account suspension test skipped; missing env: ${missing.join(", ")}`);
}

async function signIn(email: string, password: string): Promise<{
  client: SupabaseClient;
  userId: string;
}> {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    throw new Error(error?.message ?? "Sign-in failed");
  }
  return { client, userId: data.user.id };
}

async function projectIds(client: SupabaseClient): Promise<string[]> {
  const { data, error } = await client.from("projects").select("id");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ id: string }>).map((row) => row.id).sort();
}

async function organizationId(client: SupabaseClient): Promise<string> {
  const { data, error } = await client.from("organizations").select("id");
  if (error) throw new Error(error.message);
  const ids = ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
  if (ids.length !== 1) throw new Error("Expected one organization for this account");
  return ids[0];
}

async function openJobCount(client: SupabaseClient): Promise<number> {
  const result = await client
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .in("status", ["queued", "running"]);
  if (result.error) throw new Error(result.error.message);
  return result.count ?? 0;
}

test.skipIf(missing.length > 0)(
  "a suspended member cannot read the organization projects",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);
    const other = await signIn(env.STORY_ORG_OTHER_EMAIL, env.STORY_ORG_OTHER_PASSWORD);

    const admin = await owner.client.rpc("is_platform_admin");
    expect(admin.error).toBeNull();
    expect(admin.data).toBe(true);

    const ownerOrgId = await organizationId(owner.client);
    const before = await projectIds(member.client);
    expect(before.length).toBeGreaterThan(0);
    const otherBefore = await projectIds(other.client);
    expect(before.some((id) => otherBefore.includes(id))).toBe(false);

    const secondMembership = await owner.client.rpc("set_membership_role", {
      target_user_id: other.userId,
      target_organization_id: ownerOrgId,
      next_role: "member",
    });
    expect(secondMembership.error?.message ?? "").toContain("already_in_organization");
    expect(await projectIds(other.client)).toEqual(otherBefore);

    const demoteOwner = await owner.client.rpc("set_membership_role", {
      target_user_id: owner.userId,
      target_organization_id: ownerOrgId,
      next_role: "member",
    });
    expect(demoteOwner.error?.message ?? "").toContain("organization_needs_owner");

    let promoted = false;
    let memberSuspended = false;
    let orgSuspended = false;

    try {
      const promotedRole = await owner.client.rpc("set_membership_role", {
        target_user_id: member.userId,
        target_organization_id: ownerOrgId,
        next_role: "owner",
      });
      expect(promotedRole.error).toBeNull();
      promoted = true;

      const memberships = await member.client
        .from("memberships")
        .select("organization_id, user_id, role")
        .eq("user_id", member.userId);
      expect(memberships.error).toBeNull();
      expect(memberships.data).toEqual([
        { organization_id: ownerOrgId, user_id: member.userId, role: "owner" },
      ]);

      const restoredRole = await owner.client.rpc("set_membership_role", {
        target_user_id: member.userId,
        target_organization_id: ownerOrgId,
        next_role: "member",
      });
      expect(restoredRole.error).toBeNull();
      promoted = false;

      const openCheckout = await owner.client.rpc("start_checkout");
      expect(openCheckout.error).toBeNull();

      const suspended = await owner.client.rpc("suspend_user", {
        target_user_id: member.userId,
      });
      expect(suspended.error).toBeNull();
      memberSuspended = true;

      expect(await projectIds(member.client)).toEqual([]);
      expect((await projectIds(other.client)).some((id) => before.includes(id))).toBe(false);

      const memberSearch = await member.client.rpc("search_accounts", { query: "", page: 1 });
      expect(memberSearch.error?.message ?? "").toContain("not_platform_admin");

      const restored = await owner.client.rpc("restore_user", {
        target_user_id: member.userId,
      });
      expect(restored.error).toBeNull();
      memberSuspended = false;
      expect(await projectIds(member.client)).toEqual(before);

      const jobsBefore = await openJobCount(owner.client);
      const orgSuspendedResult = await owner.client.rpc("suspend_organization", {
        target_organization_id: ownerOrgId,
      });
      expect(orgSuspendedResult.error).toBeNull();
      orgSuspended = true;

      const blockedCheckout = await owner.client.rpc("start_checkout");
      expect(blockedCheckout.error?.message ?? "").toContain("organization_suspended");

      const episode = await owner.client.from("episodes").select("id").limit(1).maybeSingle();
      expect(episode.error).toBeNull();
      expect(episode.data?.id).toEqual(expect.any(String));
      const inserted = await owner.client.rpc("insert_job", {
        episode_id: episode.data?.id,
        stage: "rewrite",
        status: "queued",
        amount_usd: null,
        credit_charge: 0,
        output_path: null,
      });
      expect(inserted.error?.message ?? "").toContain("organization_suspended");
      expect(await openJobCount(owner.client)).toBe(jobsBefore);

      const orgRestored = await owner.client.rpc("restore_organization", {
        target_organization_id: ownerOrgId,
      });
      expect(orgRestored.error).toBeNull();
      orgSuspended = false;
      expect((await owner.client.rpc("start_checkout")).error).toBeNull();

      const found = await owner.client.rpc("search_accounts", {
        query: env.STORY_ORG_MEMBER_EMAIL,
        page: 1,
      });
      expect(found.error).toBeNull();
      const userIds = (
        (found.data as { users?: { rows?: Array<{ userId: string }> } }).users?.rows ?? []
      ).map((row) => row.userId);
      expect(userIds).toContain(member.userId);

      const audit = await owner.client
        .from("audit_events")
        .select("action, target_id")
        .order("created_at", { ascending: false })
        .limit(20);
      expect(audit.error).toBeNull();
      const actions = ((audit.data ?? []) as Array<{ action: string }>).map((row) => row.action);
      expect(actions).toEqual(
        expect.arrayContaining([
          "user.suspend",
          "user.restore",
          "organization.suspend",
          "organization.restore",
          "membership.role",
        ]),
      );

      const memberAudit = await member.client.from("audit_events").select("id");
      expect(memberAudit.error).toBeNull();
      expect(memberAudit.data).toEqual([]);
    } finally {
      if (promoted) {
        await owner.client.rpc("set_membership_role", {
          target_user_id: member.userId,
          target_organization_id: ownerOrgId,
          next_role: "member",
        });
      }
      if (memberSuspended) {
        await owner.client.rpc("restore_user", { target_user_id: member.userId });
      }
      if (orgSuspended) {
        await owner.client.rpc("restore_organization", {
          target_organization_id: ownerOrgId,
        });
      }
    }
  },
  60_000,
);
