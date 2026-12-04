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

type RevisionRow = {
  id: string;
  episode_id: string;
  locked_at: string;
  body: string;
  scene_numbers: string[];
};

const firstScript = [
  "## S01 | INT · Room | Dusk",
  "Ada waits.",
  "## S02 | INT · Kitchen | Night",
  "The kettle boils.",
  "## S03 | EXT · Street | Day",
  "Ada crosses.",
].join("\n");

const secondScript = [
  "## S01 | INT · Room | Dusk",
  "Ada waits by the door.",
  "## S02 | INT · Kitchen | Night",
  "The kettle boils.",
  "## S03 | EXT · Street | Day",
  "Ada crosses.",
].join("\n");

const reusedScript = [
  "## S01 | INT · Room | Dusk",
  "Ada waits.",
  "## S02 | EXT · Yard | Day",
  "A new yard.",
  "## S03 | EXT · Street | Day",
  "Ada crosses.",
].join("\n");

const omittedScript = [
  "## S01 | INT · Room | Dusk",
  "Ada waits.",
  "## S02 | OMITTED",
  "## S02A | INT · Hall | Day",
  "Ada enters the hall.",
  "## S03 | EXT · Street | Day",
  "Ada crosses.",
].join("\n");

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
  console.log(`script revision test skipped; missing env: ${missing.join(", ")}`);
}

async function signIn(email: string, password: string): Promise<SupabaseClient> {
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
  return client;
}

async function organizationIds(client: SupabaseClient): Promise<string[]> {
  const { data, error } = await client.from("organizations").select("id");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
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

async function countDebits(client: SupabaseClient, organizationId: string): Promise<number> {
  const read = await client
    .from("ledger_entries")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId)
    .eq("kind", "debit");
  if (read.error) throw new Error(read.error.message);
  return read.count ?? 0;
}

async function revisionsFor(client: SupabaseClient, episodeId: string): Promise<RevisionRow[]> {
  const read = await client
    .from("script_revisions")
    .select("id, episode_id, locked_at, body, scene_numbers")
    .eq("episode_id", episodeId)
    .order("locked_at", { ascending: true });
  if (read.error) throw new Error(read.error.message);
  return (read.data ?? []) as RevisionRow[];
}

test.skipIf(missing.length > 0)(
  "a lock stores a revision and the next lock keeps the first snapshot",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const other = await signIn(env.STORY_ORG_OTHER_EMAIL, env.STORY_ORG_OTHER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);

    const ownerOrgId = await ensureOrganization(owner, "Owner organization");
    const otherOrgId = await ensureOrganization(other, "Other organization");
    expect(ownerOrgId).not.toBe(otherOrgId);

    const memberOrgs = await organizationIds(member);
    if (memberOrgs.length === 0) {
      const invited = await owner.rpc("invite_member", {
        member_email: env.STORY_ORG_MEMBER_EMAIL,
      });
      expect(invited.error).toBeNull();
    }

    const suffix = crypto.randomUUID();
    const styleName = `Ink wash ${suffix}`;
    let styleId = "";
    try {
      const addedStyle = await owner.rpc("add_visual_style", {
        name: styleName,
        prompt_fragment: `flat ink wash, no text, ${suffix}`,
      });
      expect(addedStyle.error).toBeNull();
      expect(typeof addedStyle.data).toBe("string");
      styleId = addedStyle.data as string;

      const created = await member.rpc("create_project", {
        name: `Story 2.19 ${suffix}`,
        aspect_ratio: "16:9",
        visual_style_id: styleId,
      });
      expect(created.error).toBeNull();
      expect(typeof created.data).toBe("string");
      const projectId = created.data as string;

      const seasonRead = await member.from("seasons").select("id").eq("project_id", projectId);
      expect(seasonRead.error).toBeNull();
      const seasonId = (seasonRead.data?.[0] as { id: string } | undefined)?.id;
      expect(seasonId).toBeTruthy();

      const episodeRead = await member
        .from("episodes")
        .select("id, organization_id")
        .eq("season_id", seasonId)
        .order("position", { ascending: true });
      expect(episodeRead.error).toBeNull();
      const episode = (episodeRead.data ?? [])[0] as { id: string; organization_id: string } | undefined;
      expect(episode).toBeTruthy();
      if (!episode) return;

      const debitsBefore = await countDebits(member, episode.organization_id);
      const saved = await member.rpc("save_episode_script", {
        episode_id: episode.id,
        script_text: firstScript,
      });
      expect(saved.error).toBeNull();

      const locked = await member.rpc("lock_episode_script", {
        episode_id: episode.id,
        confirm_repeat: false,
      });
      expect(locked.error).toBeNull();
      const firstLock = locked.data as { scriptLockedAt: string; status: string };
      expect(firstLock.status).toBe("locked");

      const lockedAgain = await member.rpc("lock_episode_script", {
        episode_id: episode.id,
        confirm_repeat: false,
      });
      expect(lockedAgain.error).toBeNull();
      expect((lockedAgain.data as { scriptLockedAt: string }).scriptLockedAt).toBe(firstLock.scriptLockedAt);

      const firstRows = await revisionsFor(member, episode.id);
      expect(firstRows).toHaveLength(1);
      expect(firstRows[0]?.body).toBe(firstScript);
      expect(firstRows[0]?.scene_numbers).toEqual(["S01", "S02", "S03"]);
      expect(firstRows[0]?.locked_at).toBe(firstLock.scriptLockedAt);

      const pointed = await member
        .from("episodes")
        .select("script_revision_id, script")
        .eq("id", episode.id)
        .maybeSingle();
      expect(pointed.error).toBeNull();
      const pointer = pointed.data as { script_revision_id: string; script: string };
      expect(pointer.script_revision_id).toBe(firstRows[0]?.id);
      expect(pointer.script).toBe(firstScript);

      const hidden = await other
        .from("script_revisions")
        .select("id")
        .eq("episode_id", episode.id);
      expect(hidden.error).toBeNull();
      expect(hidden.data ?? []).toEqual([]);

      const unlocked = await member.rpc("unlock_episode_script", {
        episode_id: episode.id,
        confirm_clear: true,
      });
      expect(unlocked.error).toBeNull();
      expect(await revisionsFor(member, episode.id)).toHaveLength(1);
      const afterUnlock = await member
        .from("episodes")
        .select("script_revision_id, script_locked_at")
        .eq("id", episode.id)
        .maybeSingle();
      expect(afterUnlock.error).toBeNull();
      const unlockedRow = afterUnlock.data as {
        script_revision_id: string;
        script_locked_at: string | null;
      };
      expect(unlockedRow.script_locked_at).toBeNull();
      expect(unlockedRow.script_revision_id).toBe(firstRows[0]?.id);

      const edited = await member.rpc("save_episode_script", {
        episode_id: episode.id,
        script_text: secondScript,
      });
      expect(edited.error).toBeNull();

      const relocked = await member.rpc("lock_episode_script", {
        episode_id: episode.id,
        confirm_repeat: false,
      });
      expect(relocked.error).toBeNull();
      const secondLock = relocked.data as { scriptLockedAt: string };
      expect(secondLock.scriptLockedAt).not.toBe(firstLock.scriptLockedAt);

      const both = await revisionsFor(member, episode.id);
      expect(both).toHaveLength(2);
      expect(both[0]?.id).toBe(firstRows[0]?.id);
      expect(both[0]?.body).toBe(firstScript);
      expect(both[1]?.body).toBe(secondScript);
      expect(both[1]?.scene_numbers).toEqual(["S01", "S02", "S03"]);

      const current = await member
        .from("episodes")
        .select("script_revision_id")
        .eq("id", episode.id)
        .maybeSingle();
      expect(current.error).toBeNull();
      expect((current.data as { script_revision_id: string }).script_revision_id).toBe(both[1]?.id);

      const opened = await member.rpc("unlock_episode_script", {
        episode_id: episode.id,
        confirm_clear: true,
      });
      expect(opened.error).toBeNull();

      const reused = await member.rpc("save_episode_script", {
        episode_id: episode.id,
        script_text: reusedScript,
      });
      expect(reused.data).toBeNull();
      expect(reused.error?.message ?? "").toContain("scene_number_used");
      const stillSecond = await member.from("episodes").select("script").eq("id", episode.id).maybeSingle();
      expect(stillSecond.error).toBeNull();
      expect((stillSecond.data as { script: string }).script).toBe(secondScript);

      const omitted = await member.rpc("save_episode_script", {
        episode_id: episode.id,
        script_text: omittedScript,
      });
      expect(omitted.error).toBeNull();
      const thirdLock = await member.rpc("lock_episode_script", {
        episode_id: episode.id,
        confirm_repeat: false,
      });
      expect(thirdLock.error).toBeNull();

      const three = await revisionsFor(member, episode.id);
      expect(three).toHaveLength(3);
      expect(three[0]?.body).toBe(firstScript);
      expect(three[0]?.body).toContain("## S01 | INT · Room | Dusk");
      expect(three[0]?.body).toContain("## S03 | EXT · Street | Day");
      expect(three[2]?.body).toBe(omittedScript);
      expect(three[2]?.scene_numbers).toEqual(["S01", "S02", "S02A", "S03"]);
      expect(three[2]?.body).toContain("## S02 | OMITTED");
      expect(three[2]?.body).toContain("## S02A | INT · Hall | Day");
      expect(await countDebits(member, episode.organization_id)).toBe(debitsBefore);
    } finally {
      if (styleId !== "") {
        const retired = await owner.rpc("retire_visual_style", { style_id: styleId });
        if (retired.error) {
          throw new Error(retired.error.message);
        }
      }
    }
  },
  120_000,
);
