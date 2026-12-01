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
    `create project test skipped; missing env: ${missing.join(", ")}`,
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
  "a member creates a project the other organization cannot read, and the ratio stays locked",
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
    const projectName = `Story 1.4 ${suffix}`;
    const styleName = `Ink wash ${suffix}`;
    const promptFragment = `flat ink wash, no text, ${suffix}`;

    const created = await member.client.rpc("create_project", {
      name: projectName,
      aspect_ratio: "16:9",
      visual_style_name: styleName,
      prompt_fragment: promptFragment,
    });
    expect(created.error).toBeNull();
    expect(typeof created.data).toBe("string");
    const projectId = created.data as string;

    const projectRead = await member.client
      .from("projects")
      .select(
        "id, organization_id, name, aspect_ratio, prompt_pack_id, visual_style_id, genre, logline, cover_path",
      )
      .eq("id", projectId)
      .single();
    expect(projectRead.error).toBeNull();
    const project = projectRead.data as {
      id: string;
      organization_id: string;
      name: string;
      aspect_ratio: string;
      prompt_pack_id: string | null;
      visual_style_id: string;
      genre: string | null;
      logline: string | null;
      cover_path: string | null;
    };
    expect(project.organization_id).toBe(ownerOrgId);
    expect(project.name).toBe(projectName);
    expect(project.aspect_ratio).toBe("16:9");
    expect(project.prompt_pack_id).toBeNull();
    expect(project.genre).toBeNull();
    expect(project.logline).toBeNull();
    expect(project.cover_path).toBeNull();

    const styleRead = await member.client
      .from("visual_styles")
      .select("id, organization_id, name, prompt_fragment")
      .eq("id", project.visual_style_id)
      .single();
    expect(styleRead.error).toBeNull();
    const style = styleRead.data as {
      id: string;
      organization_id: string;
      name: string;
      prompt_fragment: string;
    };
    expect(style.organization_id).toBe(ownerOrgId);
    expect(style.name).toBe(styleName);
    expect(style.prompt_fragment).toBe(promptFragment);

    const otherProjects = await other.client.from("projects").select("id");
    expect(otherProjects.error).toBeNull();
    expect(
      ((otherProjects.data ?? []) as Array<{ id: string }>).some(
        (row) => row.id === projectId,
      ),
    ).toBe(false);

    const otherStyles = await other.client.from("visual_styles").select("id");
    expect(otherStyles.error).toBeNull();
    expect(
      ((otherStyles.data ?? []) as Array<{ id: string }>).some(
        (row) => row.id === style.id,
      ),
    ).toBe(false);

    await member.client
      .from("projects")
      .update({ aspect_ratio: "9:16" })
      .eq("id", projectId);

    const after = await member.client
      .from("projects")
      .select("aspect_ratio")
      .eq("id", projectId)
      .single();
    expect(after.error).toBeNull();
    expect((after.data as { aspect_ratio: string }).aspect_ratio).toBe("16:9");
  },
  60_000,
);
