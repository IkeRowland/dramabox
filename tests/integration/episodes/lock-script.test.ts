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

type LockResult = {
  scriptLockedAt: string | null;
  status: string;
};

const episodeColumns =
  "id, season_id, organization_id, position, title, resolution, raw_text, script, script_locked_at, status";

const shootingScript = "INT. ROOM\nReversal: hidden identity";
const differentScript = "INT. ROOM\nReversal: a different turn";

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
  console.log(`lock script test skipped; missing env: ${missing.join(", ")}`);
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

async function readEpisode(client: SupabaseClient, episodeId: string): Promise<EpisodeRow> {
  const read = await client.from("episodes").select(episodeColumns).eq("id", episodeId).maybeSingle();
  if (read.error || !read.data) throw new Error(read.error?.message ?? "Episode was not found");
  return read.data as EpisodeRow;
}

async function pgGetFunctionDef(client: SupabaseClient): Promise<string> {
  const defined = await client.rpc("pg_get_functiondef", {
    funcoid: "public.unlock_episode_script(uuid,boolean)",
  });
  if (defined.error || typeof defined.data !== "string" || defined.data.length === 0) {
    throw new Error(`pg_get_functiondef failed (${defined.error?.code ?? "empty"})`);
  }
  return defined.data;
}

test.skipIf(missing.length > 0)(
  "a saved script locks, flags a repeated reversal, and unlocks back to draft",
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
        name: `Story 2.6 ${suffix}`,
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
      .select(episodeColumns)
      .eq("season_id", seasonId)
      .order("position", { ascending: true });
    expect(episodeRead.error).toBeNull();
    const first = ((episodeRead.data ?? []) as EpisodeRow[])[0];
    expect(first).toBeTruthy();

    const added = await member.rpc("add_episode", { season_id: seasonId });
    expect(added.error).toBeNull();
    expect(typeof added.data).toBe("string");
    const second = await readEpisode(member, added.data as string);
    expect(second.position).toBeGreaterThan(first.position);

    const saved = await member.rpc("save_episode_script", {
      episode_id: first.id,
      script_text: shootingScript,
    });
    expect(saved.error).toBeNull();
    const storedFirst = await readEpisode(member, first.id);
    expect(storedFirst.script).toBe(shootingScript);

    const debitsBefore = await countDebits(member, storedFirst.organization_id);

    const locked = await member.rpc("lock_episode_script", {
      episode_id: first.id,
      confirm_repeat: false,
    });
    expect(locked.error).toBeNull();
    const firstLock = locked.data as LockResult;
    expect(typeof firstLock.scriptLockedAt).toBe("string");
    expect(firstLock.scriptLockedAt).not.toBe("");
    expect(firstLock.status).toBe("locked");

    const lockedAgain = await member.rpc("lock_episode_script", {
      episode_id: first.id,
      confirm_repeat: false,
    });
    expect(lockedAgain.error).toBeNull();
    const secondLock = lockedAgain.data as LockResult;
    expect(secondLock.scriptLockedAt).toBe(firstLock.scriptLockedAt);
    expect(secondLock.status).toBe("locked");

    const afterLock = await readEpisode(member, first.id);
    expect(afterLock.script).toBe(shootingScript);
    expect(afterLock.raw_text).toBe(storedFirst.raw_text);
    expect(afterLock.title).toBe(storedFirst.title);
    expect(afterLock.resolution).toBe(storedFirst.resolution);
    expect(afterLock.position).toBe(storedFirst.position);
    expect(afterLock.status).toBe("locked");
    expect(afterLock.script_locked_at).not.toBeNull();

    const refused = await member.rpc("save_episode_script", {
      episode_id: first.id,
      script_text: "Changed after lock.",
    });
    expect(refused.data).toBeNull();
    expect(refused.error?.message ?? "").toContain("script_locked");
    expect((await readEpisode(member, first.id)).script).toBe(shootingScript);
    expect(await countDebits(member, storedFirst.organization_id)).toBe(debitsBefore);

    const otherLock = await other.rpc("lock_episode_script", {
      episode_id: first.id,
      confirm_repeat: true,
    });
    expect(otherLock.data).toBeNull();
    expect(otherLock.error?.message ?? "").toMatch(/episode_not_found|forbidden/);

    const savedSecond = await member.rpc("save_episode_script", {
      episode_id: second.id,
      script_text: shootingScript,
    });
    expect(savedSecond.error).toBeNull();
    expect((await readEpisode(member, second.id)).script).toBe(shootingScript);

    const repeat = await member.rpc("lock_episode_script", {
      episode_id: second.id,
      confirm_repeat: false,
    });
    expect(repeat.data).toBeNull();
    expect(repeat.error?.message ?? "").toContain("reversal_repeat");
    expect((await readEpisode(member, second.id)).script_locked_at).toBeNull();

    const confirmed = await member.rpc("lock_episode_script", {
      episode_id: second.id,
      confirm_repeat: true,
    });
    expect(confirmed.error).toBeNull();
    const confirmedLock = confirmed.data as LockResult;
    expect(typeof confirmedLock.scriptLockedAt).toBe("string");
    expect(confirmedLock.status).toBe("locked");
    const lockedSecond = await readEpisode(member, second.id);
    expect(lockedSecond.status).toBe("locked");
    expect(lockedSecond.script_locked_at).not.toBeNull();

    const unconfirmed = await member.rpc("unlock_episode_script", {
      episode_id: second.id,
      confirm_clear: false,
    });
    expect(unconfirmed.data).toBeNull();
    expect(unconfirmed.error?.message ?? "").toContain("unlock_unconfirmed");
    expect((await readEpisode(member, second.id)).script_locked_at).toBe(lockedSecond.script_locked_at);

    const unlocked = await member.rpc("unlock_episode_script", {
      episode_id: second.id,
      confirm_clear: true,
    });
    expect(unlocked.error).toBeNull();
    const unlockedBody = unlocked.data as LockResult;
    expect(unlockedBody.scriptLockedAt).toBeNull();
    expect(unlockedBody.status).toBe("draft");
    const draftSecond = await readEpisode(member, second.id);
    expect(draftSecond.script_locked_at).toBeNull();
    expect(draftSecond.status).toBe("draft");
    expect(draftSecond.script).toBe(shootingScript);

    const definition = await pgGetFunctionDef(member);
    expect(definition).toContain("still_approved");
    expect(definition).toContain("sheet_approved_at");
    expect(definition).toContain("lipsync_accepted");
    expect(definition).not.toContain("delete from");
    expect(definition).not.toContain("storage.objects");

    const thirdAdded = await member.rpc("add_episode", { season_id: seasonId });
    expect(thirdAdded.error).toBeNull();
    expect(typeof thirdAdded.data).toBe("string");
    const thirdId = thirdAdded.data as string;
    const empty = await member.rpc("lock_episode_script", {
      episode_id: thirdId,
      confirm_repeat: false,
    });
    expect(empty.data).toBeNull();
    expect(empty.error?.message ?? "").toContain("script_empty");
    const third = await readEpisode(member, thirdId);
    expect(third.script_locked_at).toBeNull();
    expect(third.status).toBe("draft");

    const savedDifferent = await member.rpc("save_episode_script", {
      episode_id: second.id,
      script_text: differentScript,
    });
    expect(savedDifferent.error).toBeNull();
    expect((await readEpisode(member, second.id)).script).toBe(differentScript);

    const different = await member.rpc("lock_episode_script", {
      episode_id: second.id,
      confirm_repeat: false,
    });
    expect(different.error).toBeNull();
    const differentLock = different.data as LockResult;
    expect(typeof differentLock.scriptLockedAt).toBe("string");
    expect(differentLock.status).toBe("locked");
    expect((await readEpisode(member, first.id)).status).toBe("locked");
    } finally {
      if (styleId !== "") {
        const retired = await owner.rpc("retire_visual_style", { style_id: styleId });
        if (retired.error) {
          throw new Error(retired.error.message);
        }
        const activeStyles = await owner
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
  120_000,
);
