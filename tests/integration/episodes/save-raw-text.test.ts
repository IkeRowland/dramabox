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

const episodeColumns =
  "id, season_id, organization_id, position, title, resolution, raw_text, script, script_locked_at, status";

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
  console.log(`save raw text test skipped; missing env: ${missing.join(", ")}`);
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
  const { data, error } = await client.from("memberships").select("organization_id, user_id, role");
  if (error) throw new Error(error.message);
  return (data ?? []) as MembershipRow[];
}

async function ensureOrganization(client: SupabaseClient, name: string): Promise<string> {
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

async function readEpisode(client: SupabaseClient, episodeId: string): Promise<EpisodeRow> {
  const read = await client.from("episodes").select(episodeColumns).eq("id", episodeId).maybeSingle();
  if (read.error) throw new Error(read.error.message);
  if (!read.data) throw new Error("Episode was not found");
  return read.data as EpisodeRow;
}

test.skipIf(missing.length > 0)(
  "a member saves raw text, copies it into the script, and another organization cannot read it",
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

    const memberOrgIds = await organizationIds(member.client);
    expect(memberOrgIds).toContain(ownerOrgId);
    expect(memberOrgIds).not.toContain(otherOrgId);
    expect(
      (await membershipRows(member.client)).find((row) => row.user_id === member.userId)?.role,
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
        name: `Story 2.1 ${suffix}`,
        aspect_ratio: "16:9",
        visual_style_id: styleId,
      });
    expect(created.error).toBeNull();
    expect(typeof created.data).toBe("string");
    const projectId = created.data as string;

    const seasonRead = await member.client.from("seasons").select("id").eq("project_id", projectId);
    expect(seasonRead.error).toBeNull();
    const seasonId = (seasonRead.data?.[0] as { id: string } | undefined)?.id;
    expect(seasonId).toBeTruthy();

    const episodeRead = await member.client
      .from("episodes")
      .select(episodeColumns)
      .eq("season_id", seasonId)
      .order("position", { ascending: true });
    expect(episodeRead.error).toBeNull();
    const first = ((episodeRead.data ?? []) as EpisodeRow[])[0];
    expect(first).toBeTruthy();
    expect(first.raw_text).toBe("");
    expect(first.script).toBe("");
    expect(first.script_locked_at).toBeNull();
    expect(first.status).toBe("draft");

    const novel = "Mara counted thirteen leaks before the tin roof went quiet.";
    const revised = "Mara stopped counting when the thirteenth leak found her sleeve.";

    const saved = await member.client.rpc("save_episode_raw", {
      episode_id: first.id,
      raw_text: novel,
    });
    expect(saved.error).toBeNull();
    expect(saved.data).toBe(novel);

    const afterSave = await readEpisode(member.client, first.id);
    expect(afterSave.raw_text).toBe(novel);
    expect(afterSave.script).toBe("");
    expect(afterSave.script_locked_at).toBeNull();
    expect(afterSave.status).toBe("draft");
    expect(afterSave.title).toBe(first.title);
    expect(afterSave.resolution).toBe(first.resolution);

    const copied = await member.client.rpc("copy_raw_text_to_script", {
      episode_id: first.id,
    });
    expect(copied.error).toBeNull();
    expect(copied.data).toBe(novel);

    const afterCopy = await readEpisode(member.client, first.id);
    expect(afterCopy.raw_text).toBe(novel);
    expect(afterCopy.script).toBe(novel);
    expect(afterCopy.script_locked_at).toBeNull();
    expect(afterCopy.status).toBe("draft");

    const resaved = await member.client.rpc("save_episode_raw", {
      episode_id: first.id,
      raw_text: revised,
    });
    expect(resaved.error).toBeNull();
    expect(resaved.data).toBe(revised);

    const afterRevise = await readEpisode(member.client, first.id);
    expect(afterRevise.raw_text).toBe(revised);
    expect(afterRevise.script).toBe(novel);
    expect(afterRevise.script_locked_at).toBeNull();

    const cleared = await member.client.rpc("save_episode_raw", {
      episode_id: first.id,
      raw_text: "",
    });
    expect(cleared.error).toBeNull();
    expect(cleared.data).toBe("");

    const afterClear = await readEpisode(member.client, first.id);
    expect(afterClear.raw_text).toBe("");
    expect(afterClear.script).toBe(novel);
    expect(afterClear.script_locked_at).toBeNull();

    const emptyCopy = await member.client.rpc("copy_raw_text_to_script", {
      episode_id: first.id,
    });
    expect(emptyCopy.error?.message ?? "").toContain("raw_empty");
    const afterEmptyCopy = await readEpisode(member.client, first.id);
    expect(afterEmptyCopy.script).toBe(novel);
    expect(afterEmptyCopy.raw_text).toBe("");

    const spaces = await member.client.rpc("save_episode_raw", {
      episode_id: first.id,
      raw_text: "   ",
    });
    expect(spaces.error).toBeNull();
    const spaceCopy = await member.client.rpc("copy_raw_text_to_script", {
      episode_id: first.id,
    });
    expect(spaceCopy.error?.message ?? "").toContain("raw_empty");
    const afterSpaces = await readEpisode(member.client, first.id);
    expect(afterSpaces.raw_text).toBe("   ");
    expect(afterSpaces.script).toBe(novel);
    expect(afterSpaces.script_locked_at).toBeNull();
    expect(afterSpaces.status).toBe("draft");

    const otherSave = await other.client.rpc("save_episode_raw", {
      episode_id: first.id,
      raw_text: "A paragraph from the other organization.",
    });
    expect(otherSave.error).not.toBeNull();
    expect(otherSave.error?.message ?? "").toMatch(/episode_not_found|forbidden/);

    const otherCopy = await other.client.rpc("copy_raw_text_to_script", {
      episode_id: first.id,
    });
    expect(otherCopy.error).not.toBeNull();
    expect(otherCopy.error?.message ?? "").toMatch(/episode_not_found|forbidden/);

    const hidden = await other.client
      .from("episodes")
      .select("id, raw_text, script")
      .eq("id", first.id);
    expect(hidden.error).toBeNull();
    expect(hidden.data ?? []).toHaveLength(0);

    const unchanged = await readEpisode(member.client, first.id);
    expect(unchanged.raw_text).toBe("   ");
    expect(unchanged.script).toBe(novel);
    expect(unchanged.script_locked_at).toBeNull();

    const jobs = await member.client.from("jobs").select("id").eq("episode_id", first.id);
    expect(jobs.error).toBeNull();
    expect(jobs.data ?? []).toHaveLength(0);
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
  90_000,
);
