import { existsSync, readFileSync } from "node:fs";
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
  console.log(`organization grok key boundary test skipped; missing env: ${missing.join(", ")}`);
}

async function signIn(email: string, password: string): Promise<{
  client: SupabaseClient;
  userId: string;
}> {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(error?.message ?? "Sign-in failed");
  return { client, userId: data.user.id };
}

async function organizationIds(client: SupabaseClient): Promise<string[]> {
  const { data, error } = await client.from("organizations").select("id");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
}

async function ensureOrganization(client: SupabaseClient, name: string): Promise<string> {
  const existing = await organizationIds(client);
  if (existing.length > 1) throw new Error("Expected at most one organization for this account");
  if (existing.length === 1) return existing[0] ?? "";

  const created = await client.rpc("create_organization", { name });
  if (created.error) throw new Error(created.error.message);
  const ids = await organizationIds(client);
  if (ids.length !== 1) throw new Error("Organization was not created");
  return ids[0] ?? "";
}

async function suffixOf(client: SupabaseClient, organizationId: string): Promise<string | null> {
  const result = await client
    .from("organization_grok_keys")
    .select("secret_suffix")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (result.error) throw new Error(result.error.message);
  const suffix = result.data?.secret_suffix;
  return typeof suffix === "string" ? suffix : null;
}

test.skipIf(missing.length > 0)(
  "a member who is not the owner cannot write the key, and another organization cannot read it",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const other = await signIn(env.STORY_ORG_OTHER_EMAIL, env.STORY_ORG_OTHER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);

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

    const membership = await member.client
      .from("memberships")
      .select("organization_id, role")
      .eq("user_id", member.userId)
      .maybeSingle();
    expect(membership.error).toBeNull();
    expect(membership.data?.organization_id).toBe(ownerOrgId);
    expect(membership.data?.role).toBe("member");

    const before = await suffixOf(owner.client, ownerOrgId);
    let created = false;
    if (before === null) {
      const replaced = await owner.client.rpc("replace_organization_grok_key", {
        secret_ciphertext: "v1.story-122-boundary",
        secret_suffix: "t122",
      });
      expect(replaced.error).toBeNull();
      created = true;
    }

    try {
      const ownerSuffix = await suffixOf(owner.client, ownerOrgId);
      expect(ownerSuffix).not.toBeNull();

      const ownerSecret = await owner.client.from("organization_grok_keys").select("secret_ciphertext");
      expect(ownerSecret.error).toBeTruthy();
      expect(ownerSecret.error?.message.toLowerCase()).toMatch(/permission denied|secret_ciphertext/);

      const memberSecret = await member.client.from("organization_grok_keys").select("secret_ciphertext");
      expect(memberSecret.error).toBeTruthy();
      expect(memberSecret.error?.message.toLowerCase()).toMatch(/permission denied|secret_ciphertext/);

      const memberWrite = await member.client.rpc("replace_organization_grok_key", {
        secret_ciphertext: "v1.member-must-not-write",
        secret_suffix: "nope",
      });
      expect(memberWrite.error).toBeTruthy();
      expect(memberWrite.error?.message.toLowerCase()).toContain("not_owner");

      const memberRemove = await member.client.rpc("remove_organization_grok_key");
      expect(memberRemove.error).toBeTruthy();
      expect(memberRemove.error?.message.toLowerCase()).toContain("not_owner");
      expect(await suffixOf(owner.client, ownerOrgId)).toBe(ownerSuffix);

      const otherRows = await other.client
        .from("organization_grok_keys")
        .select("organization_id, secret_suffix")
        .eq("organization_id", ownerOrgId);
      expect(otherRows.error).toBeNull();
      expect(otherRows.data ?? []).toEqual([]);

      const otherSecret = await other.client.from("organization_grok_keys").select("secret_ciphertext");
      expect(otherSecret.error).toBeTruthy();

      const otherUpdate = await other.client
        .from("organization_grok_keys")
        .update({ secret_suffix: "hack" })
        .eq("organization_id", ownerOrgId);
      expect(otherUpdate.error).toBeTruthy();
      expect(await suffixOf(owner.client, ownerOrgId)).toBe(ownerSuffix);

      const visible = await member.client
        .from("organization_grok_keys")
        .select("organization_id, secret_suffix, updated_at")
        .eq("organization_id", ownerOrgId)
        .maybeSingle();
      expect(visible.error).toBeNull();
      expect(visible.data?.secret_suffix).toBe(ownerSuffix);
      expect(visible.data).not.toHaveProperty("secret_ciphertext");
    } finally {
      if (created) {
        const removed = await owner.client.rpc("remove_organization_grok_key");
        expect(removed.error).toBeNull();
        expect(await suffixOf(owner.client, ownerOrgId)).toBeNull();
      }
    }
  },
  30_000,
);
