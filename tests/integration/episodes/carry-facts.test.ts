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
  script_locked_at: string | null;
};

type FactRow = {
  id: string;
  kind: string;
  subject: string;
  statement: string;
  still_true: boolean;
  source_episode_id: string;
};

type StoredFact = {
  id: string;
  stillTrue: boolean;
  sourceEpisodeId: string;
  statement: string;
};

const factColumns = "id, kind, subject, statement, still_true, source_episode_id";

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
  console.log(`carry facts test skipped; missing env: ${missing.join(", ")}`);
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

async function countEpisodes(client: SupabaseClient, seasonId: string): Promise<number> {
  const read = await client
    .from("episodes")
    .select("id", { count: "exact", head: true })
    .eq("season_id", seasonId);
  if (read.error) throw new Error(read.error.message);
  return read.count ?? 0;
}

async function listFacts(client: SupabaseClient, episodeId: string): Promise<FactRow[]> {
  const read = await client.from("facts").select(factColumns).eq("episode_id", episodeId);
  if (read.error) throw new Error(read.error.message);
  return (read.data ?? []) as FactRow[];
}

async function readEpisode(client: SupabaseClient, episodeId: string): Promise<EpisodeRow> {
  const read = await client
    .from("episodes")
    .select("id, script_locked_at")
    .eq("id", episodeId)
    .maybeSingle();
  if (read.error || !read.data) throw new Error(read.error?.message ?? "Episode was not found");
  return read.data as EpisodeRow;
}

async function readBoundary(client: SupabaseClient, seasonId: string): Promise<string> {
  const read = await client.from("seasons").select("boundary").eq("id", seasonId).maybeSingle();
  if (read.error || !read.data) throw new Error(read.error?.message ?? "Season was not found");
  return (read.data as { boundary: string }).boundary;
}

test.skipIf(missing.length > 0)(
  "a new episode inherits still-true facts and the last episode stores one ending line",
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
        name: `Story 2.7 ${suffix}`,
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
    const first = (episodeRead.data ?? [])[0] as { id: string; organization_id: string } | undefined;
    expect(first).toBeTruthy();
    const episode1Id = first?.id ?? "";
    const organizationId = first?.organization_id ?? "";

    const assets = await member.from("assets").select("id").eq("project_id", projectId);
    expect(assets.error).toBeNull();
    expect(assets.data ?? []).toEqual([]);

    const debitsBefore = await countDebits(member, organizationId);
    const motive = await member.rpc("save_episode_fact", {
      episode_id: episode1Id,
      fact_id: null,
      kind: "motive",
      subject: `Ada ${suffix}`,
      statement: "Ada wants the key.",
      still_true: true,
    });
    expect(motive.error).toBeNull();
    const motiveId = (motive.data as StoredFact).id;
    expect(motiveId).toBeTruthy();

    const departed = await member.rpc("save_episode_fact", {
      episode_id: episode1Id,
      fact_id: null,
      kind: "event",
      subject: `Bob ${suffix}`,
      statement: "Bob left the house.",
      still_true: false,
    });
    expect(departed.error).toBeNull();

    const added = await member.rpc("add_episode", { season_id: seasonId });
    expect(added.error).toBeNull();
    expect(typeof added.data).toBe("string");
    const episode2Id = added.data as string;
    expect(episode2Id).not.toBe(episode1Id);

    const episode2Facts = await listFacts(member, episode2Id);
    expect(episode2Facts).toHaveLength(1);
    const copied = episode2Facts[0];
    expect(copied?.id).not.toBe(motiveId);
    expect(copied?.kind).toBe("motive");
    expect(copied?.subject).toBe(`Ada ${suffix}`);
    expect(copied?.statement).toBe("Ada wants the key.");
    expect(copied?.still_true).toBe(true);
    expect(copied?.source_episode_id).toBe(episode1Id);
    expect(episode2Facts.some((row) => row.statement === "Bob left the house.")).toBe(false);

    const episode1Facts = await listFacts(member, episode1Id);
    expect(episode1Facts).toHaveLength(2);
    expect(episode1Facts.find((row) => row.statement === "Ada wants the key.")?.still_true).toBe(true);
    expect(episode1Facts.some((row) => row.statement === "Bob left the house.")).toBe(true);
    expect(await countDebits(member, organizationId)).toBe(debitsBefore);

    const episodesBeforeDenial = await countEpisodes(member, seasonId ?? "");
    const deniedAdd = await other.rpc("add_episode", { season_id: seasonId });
    expect(deniedAdd.data).toBeNull();
    expect(deniedAdd.error).not.toBeNull();
    expect(await countEpisodes(member, seasonId ?? "")).toBe(episodesBeforeDenial);

    const marked = await member.rpc("save_episode_fact", {
      episode_id: episode2Id,
      fact_id: copied?.id,
      kind: "motive",
      subject: `Ada ${suffix}`,
      statement: "Ada wants the key.",
      still_true: false,
    });
    expect(marked.error).toBeNull();
    const markedFact = marked.data as StoredFact;
    expect(markedFact.stillTrue).toBe(false);
    expect(markedFact.sourceEpisodeId).toBe(episode1Id);

    const prop = await member.rpc("save_episode_fact", {
      episode_id: episode2Id,
      fact_id: null,
      kind: "prop",
      subject: `Key ${suffix}`,
      statement: "The key is in the drawer.",
      still_true: true,
    });
    expect(prop.error).toBeNull();
    const propFact = prop.data as StoredFact;
    expect(propFact.sourceEpisodeId).toBe(episode2Id);
    expect(propFact.statement).toBe("The key is in the drawer.");

    const third = await member.rpc("add_episode", { season_id: seasonId });
    expect(third.error).toBeNull();
    expect(typeof third.data).toBe("string");
    const episode3Id = third.data as string;

    const episode3Facts = await listFacts(member, episode3Id);
    expect(episode3Facts).toHaveLength(1);
    expect(episode3Facts[0]?.statement).toBe("The key is in the drawer.");
    expect(episode3Facts[0]?.source_episode_id).toBe(episode2Id);
    expect(episode3Facts[0]?.still_true).toBe(true);
    expect(episode3Facts.some((row) => row.statement === "Ada wants the key.")).toBe(false);

    const episode1AfterCopy = await listFacts(member, episode1Id);
    expect(
      episode1AfterCopy.find((row) => row.statement === "Ada wants the key.")?.still_true,
    ).toBe(true);

    const savedScript = await member.rpc("save_episode_script", {
      episode_id: episode1Id,
      script_text: "INT. ROOM",
    });
    expect(savedScript.error).toBeNull();
    const locked = await member.rpc("lock_episode_script", {
      episode_id: episode1Id,
      confirm_repeat: false,
    });
    expect(locked.error).toBeNull();
    const lockedEpisode = await readEpisode(member, episode1Id);
    expect(lockedEpisode.script_locked_at).not.toBeNull();
    const lockedAt = lockedEpisode.script_locked_at;
    const statementsBefore = (await listFacts(member, episode1Id))
      .map((row) => row.statement)
      .sort();

    const fourth = await member.rpc("add_episode", { season_id: seasonId });
    expect(fourth.error).toBeNull();
    expect(typeof fourth.data).toBe("string");
    const episode4Id = fourth.data as string;

    const stillLocked = await readEpisode(member, episode1Id);
    expect(stillLocked.script_locked_at).toBe(lockedAt);
    expect((await listFacts(member, episode1Id)).map((row) => row.statement).sort()).toEqual(
      statementsBefore,
    );
    expect((await readEpisode(member, episode4Id)).script_locked_at).toBeNull();

    const refusedFact = await member.rpc("save_episode_fact", {
      episode_id: episode1Id,
      fact_id: motiveId,
      kind: "motive",
      subject: `Ada ${suffix}`,
      statement: "Ada wants the key.",
      still_true: false,
    });
    expect(refusedFact.data).toBeNull();
    expect(refusedFact.error?.message ?? "").toContain("script_locked");
    expect(
      (await listFacts(member, episode1Id)).find((row) => row.id === motiveId)?.still_true,
    ).toBe(true);

    const storedEnding = await member.rpc("save_season_boundary", {
      season_id: seasonId,
      boundary: "The cousins meet again",
    });
    expect(storedEnding.error).toBeNull();
    expect(storedEnding.data).toEqual({ boundary: "The cousins meet again" });
    expect(await readBoundary(member, seasonId ?? "")).toBe("The cousins meet again");

    const cleared = await member.rpc("save_season_boundary", {
      season_id: seasonId,
      boundary: "",
    });
    expect(cleared.error).toBeNull();
    expect(await readBoundary(member, seasonId ?? "")).toBe("");

    const broken = await member.rpc("save_season_boundary", {
      season_id: seasonId,
      boundary: "Line one\nLine two",
    });
    expect(broken.data).toBeNull();
    expect(broken.error?.message ?? "").toContain("invalid_boundary");
    expect(await readBoundary(member, seasonId ?? "")).toBe("");

    const deniedBoundary = await other.rpc("save_season_boundary", {
      season_id: seasonId,
      boundary: "Stolen ending",
    });
    expect(deniedBoundary.data).toBeNull();
    expect(deniedBoundary.error).not.toBeNull();
    expect(await readBoundary(member, seasonId ?? "")).toBe("");

    const episodeJobs = await member
      .from("jobs")
      .select("id")
      .in("episode_id", [episode1Id, episode2Id, episode3Id, episode4Id]);
    expect(episodeJobs.error).toBeNull();
    expect(episodeJobs.data ?? []).toEqual([]);
    expect(await countDebits(member, organizationId)).toBe(debitsBefore);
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
  180_000,
);
