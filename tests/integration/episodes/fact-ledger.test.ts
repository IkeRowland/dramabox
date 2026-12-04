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
  organization_id: string;
  raw_text: string;
  script: string;
};

type StoredFact = {
  id: string;
  episodeId: string;
  kind: string;
  subject: string;
  statement: string;
  stillTrue: boolean;
  sourceEpisodeId: string;
};

type FactRow = {
  id: string;
  kind: string;
  subject: string;
  statement: string;
  still_true: boolean;
  source_episode_id: string;
};

const episodeColumns = "id, organization_id, raw_text, script";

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
  console.log(`fact ledger test skipped; missing env: ${missing.join(", ")}`);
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

async function countExact(
  client: SupabaseClient,
  table: "jobs" | "ledger_entries",
  filters: Record<string, string>,
): Promise<number> {
  let query = client.from(table).select("id", { count: "exact", head: true });
  for (const [column, value] of Object.entries(filters)) {
    query = query.eq(column, value);
  }
  const read = await query;
  if (read.error) throw new Error(read.error.message);
  return read.count ?? 0;
}

test.skipIf(missing.length > 0)(
  "a member stores a fact, edits it, and a later script save leaves the row",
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
        name: `Story 2.5 ${suffix}`,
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

    const rawParagraph = "Once upon a time.";
    const subject = `Ada ${suffix}`;
    const savedRaw = await member.rpc("save_episode_raw", {
      episode_id: first.id,
      raw_text: rawParagraph,
    });
    expect(savedRaw.error).toBeNull();

    const debitsBefore = await countExact(member, "ledger_entries", {
      organization_id: first.organization_id,
      kind: "debit",
    });

    const createdFact = await member.rpc("save_episode_fact", {
      episode_id: first.id,
      fact_id: null,
      kind: "motive",
      subject,
      statement: "Ada wants the key.",
      still_true: true,
    });
    expect(createdFact.error).toBeNull();
    const stored = createdFact.data as StoredFact;
    expect(stored.id).toBeTruthy();
    expect(stored.episodeId).toBe(first.id);
    expect(stored.kind).toBe("motive");
    expect(stored.subject).toBe(subject);
    expect(stored.statement).toBe("Ada wants the key.");
    expect(stored.stillTrue).toBe(true);
    expect(stored.sourceEpisodeId).toBe(first.id);
    expect(stored).not.toHaveProperty("organizationId");

    const selected = await member.from("facts").select(factColumns).eq("id", stored.id).maybeSingle();
    expect(selected.error).toBeNull();
    expect(selected.data).toEqual({
      id: stored.id,
      kind: "motive",
      subject,
      statement: "Ada wants the key.",
      still_true: true,
      source_episode_id: first.id,
    });

    const updatedFact = await member.rpc("save_episode_fact", {
      episode_id: first.id,
      fact_id: stored.id,
      kind: "wardrobe",
      subject,
      statement: "Ada wears a red coat.",
      still_true: false,
    });
    expect(updatedFact.error).toBeNull();
    const updated = updatedFact.data as StoredFact;
    expect(updated.id).toBe(stored.id);
    expect(updated.kind).toBe("wardrobe");
    expect(updated.statement).toBe("Ada wears a red coat.");
    expect(updated.stillTrue).toBe(false);
    expect(updated.sourceEpisodeId).toBe(first.id);

    const afterUpdate = await member.from("facts").select("id").eq("episode_id", first.id);
    expect(afterUpdate.error).toBeNull();
    expect(afterUpdate.data).toHaveLength(1);

    const savedScript = await member.rpc("save_episode_script", {
      episode_id: first.id,
      script_text: "Member edit.",
    });
    expect(savedScript.error).toBeNull();

    const episode = await member.from("episodes").select(episodeColumns).eq("id", first.id).maybeSingle();
    expect(episode.error).toBeNull();
    const episodeRow = episode.data as EpisodeRow;
    expect(episodeRow.script).toBe("Member edit.");
    expect(episodeRow.raw_text).toBe(rawParagraph);

    const afterScript = await member.from("facts").select(factColumns).eq("id", stored.id).maybeSingle();
    expect(afterScript.error).toBeNull();
    expect(afterScript.data).toEqual({
      id: stored.id,
      kind: "wardrobe",
      subject,
      statement: "Ada wears a red coat.",
      still_true: false,
      source_episode_id: first.id,
    } satisfies FactRow);

    const blank = await member.rpc("save_episode_fact", {
      episode_id: first.id,
      fact_id: null,
      kind: "motive",
      subject: "   ",
      statement: "This must not be stored.",
      still_true: true,
    });
    expect(blank.data).toBeNull();
    expect(blank.error?.message ?? "").toContain("invalid_fact");

    const afterBlank = await member
      .from("facts")
      .select("id, statement")
      .eq("episode_id", first.id);
    expect(afterBlank.error).toBeNull();
    expect(afterBlank.data).toEqual([{ id: stored.id, statement: "Ada wears a red coat." }]);

    const hidden = await other.from("facts").select("id").eq("id", stored.id);
    expect(hidden.error).toBeNull();
    expect(hidden.data ?? []).toEqual([]);

    const refused = await other.rpc("save_episode_fact", {
      episode_id: first.id,
      fact_id: null,
      kind: "prop",
      subject: "Key",
      statement: "The key is on the table.",
      still_true: true,
    });
    expect(refused.data).toBeNull();
    expect(refused.error).not.toBeNull();
    expect(refused.error?.message ?? "").toMatch(/episode_not_found|forbidden/);

    expect(
      await countExact(member, "ledger_entries", {
        organization_id: first.organization_id,
        kind: "debit",
      }),
    ).toBe(debitsBefore);

    const openJobs = await member
      .from("jobs")
      .select("id")
      .eq("episode_id", first.id)
      .in("status", ["queued", "running"]);
    expect(openJobs.error).toBeNull();
    expect(openJobs.data ?? []).toEqual([]);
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
  90_000,
);
