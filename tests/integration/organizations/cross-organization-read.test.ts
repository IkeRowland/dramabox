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
    `cross-organization read test skipped; missing env: ${missing.join(", ")}`,
  );
}

function sortMemberships(rows: MembershipRow[]): MembershipRow[] {
  return [...rows].sort((left, right) =>
    `${left.organization_id}:${left.user_id}:${left.role}`.localeCompare(
      `${right.organization_id}:${right.user_id}:${right.role}`,
    ),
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

test.skipIf(missing.length > 0)(
  "a member cannot read another organization's rows",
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

    const memberOrgsBeforeInvite = await organizationIds(member.client);
    if (memberOrgsBeforeInvite.length === 0) {
      const invited = await owner.client.rpc("invite_member", {
        member_email: env.STORY_ORG_MEMBER_EMAIL,
      });
      expect(invited.error).toBeNull();
    }

    const memberOrgIds = await organizationIds(member.client);
    expect(memberOrgIds).toContain(ownerOrgId);
    expect(memberOrgIds).not.toContain(otherOrgId);

    const memberMemberships = await membershipRows(member.client);
    expect(
      memberMemberships.some((row) => row.organization_id === otherOrgId),
    ).toBe(false);
    expect(
      memberMemberships.find((row) => row.user_id === owner.userId)?.role,
    ).toBe("owner");
    expect(
      memberMemberships.find((row) => row.user_id === member.userId)?.role,
    ).toBe("member");

    const otherOrgIds = await organizationIds(other.client);
    expect(otherOrgIds).toContain(otherOrgId);
    expect(otherOrgIds).not.toContain(ownerOrgId);

    const beforeRejection = sortMemberships(await membershipRows(member.client));
    const memberInvite = await member.client.rpc("invite_member", {
      member_email: env.STORY_ORG_OTHER_EMAIL,
    });
    const memberRemove = await member.client.rpc("remove_member", {
      member_user_id: owner.userId,
    });
    expect(memberInvite.error).not.toBeNull();
    expect(memberRemove.error).not.toBeNull();
    expect(sortMemberships(await membershipRows(member.client))).toEqual(
      beforeRejection,
    );
    expect(await organizationIds(member.client)).toEqual(memberOrgIds);

    const removed = await owner.client.rpc("remove_member", {
      member_user_id: member.userId,
    });
    expect(removed.error).toBeNull();
    expect(await organizationIds(member.client)).toEqual([]);
    expect(
      (await membershipRows(member.client)).some(
        (row) => row.organization_id === otherOrgId,
      ),
    ).toBe(false);

    const invitedAgain = await owner.client.rpc("invite_member", {
      member_email: env.STORY_ORG_MEMBER_EMAIL,
    });
    expect(invitedAgain.error).toBeNull();

    const restored = await organizationIds(member.client);
    expect(restored).toContain(ownerOrgId);
    expect(restored).not.toContain(otherOrgId);
    expect(
      (await membershipRows(member.client)).some(
        (row) => row.organization_id === otherOrgId,
      ),
    ).toBe(false);
  },
  60_000,
);
