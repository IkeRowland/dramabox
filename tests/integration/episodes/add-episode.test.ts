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

type SeasonRow = {
  id: string;
  project_id: string;
  organization_id: string;
  position: number;
  boundary: string;
};

type EpisodeRow = {
  id: string;
  season_id: string;
  organization_id: string;
  position: number;
  title: string;
  resolution: string;
  raw_text: string;
  script: string;
  script_locked_at: string | null;
  status: string;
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
    `add episode test skipped; missing env: ${missing.join(", ")}`,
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

test.skipIf(missing.length > 0)(
  "a member starts with season 1 and episode 1, adds episode 2, and the other organization cannot see or add it",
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
        name: `Story 1.5 ${suffix}`,
        aspect_ratio: "16:9",
        visual_style_id: styleId,
      });
    expect(created.error).toBeNull();
    expect(typeof created.data).toBe("string");
    const projectId = created.data as string;

    const seasonRead = await member.client
      .from("seasons")
      .select("id, project_id, organization_id, position, boundary")
      .eq("project_id", projectId);
    expect(seasonRead.error).toBeNull();
    const seasons = (seasonRead.data ?? []) as SeasonRow[];
    expect(seasons).toHaveLength(1);
    const season = seasons[0];
    expect(season.project_id).toBe(projectId);
    expect(season.organization_id).toBe(ownerOrgId);
    expect(season.position).toBe(1);
    expect(season.boundary).toBe("");

    const episodeRead = await member.client
      .from("episodes")
      .select(
        "id, season_id, organization_id, position, title, resolution, raw_text, script, script_locked_at, status",
      )
      .eq("season_id", season.id)
      .order("position", { ascending: true });
    expect(episodeRead.error).toBeNull();
    const episodes = (episodeRead.data ?? []) as EpisodeRow[];
    expect(episodes).toHaveLength(1);
    const first = episodes[0];
    expect(first.season_id).toBe(season.id);
    expect(first.organization_id).toBe(ownerOrgId);
    expect(first.position).toBe(1);
    expect(first.title).toBe("Episode 1");
    expect(first.resolution).toBe("720p");
    expect(first.raw_text).toBe("");
    expect(first.script).toBe("");
    expect(first.script_locked_at).toBeNull();
    expect(first.status).toBe("draft");

    const otherSeasons = await other.client.from("seasons").select("id");
    expect(otherSeasons.error).toBeNull();
    expect(idsOf(otherSeasons.data as Array<{ id: string }> | null)).not.toContain(season.id);

    const otherEpisodes = await other.client.from("episodes").select("id");
    expect(otherEpisodes.error).toBeNull();
    expect(idsOf(otherEpisodes.data as Array<{ id: string }> | null)).not.toContain(first.id);

    const added = await member.client.rpc("add_episode", { season_id: season.id });
    expect(added.error).toBeNull();
    expect(typeof added.data).toBe("string");

    const afterAdd = await member.client
      .from("episodes")
      .select("id, position, title")
      .eq("season_id", season.id)
      .order("position", { ascending: true });
    expect(afterAdd.error).toBeNull();
    const listed = (afterAdd.data ?? []) as Array<{
      id: string;
      position: number;
      title: string;
    }>;
    expect(listed).toHaveLength(2);
    expect(listed[1]?.position).toBe(2);
    expect(listed[1]?.title).toBe("Episode 2");
    expect(listed[1]?.id).toBe(added.data);

    const denied = await other.client.rpc("add_episode", { season_id: season.id });
    expect(denied.error).not.toBeNull();

    const stillTwo = await member.client
      .from("episodes")
      .select("id")
      .eq("season_id", season.id);
    expect(stillTwo.error).toBeNull();
    expect(stillTwo.data).toHaveLength(2);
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
