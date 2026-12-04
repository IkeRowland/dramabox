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
  raw_text: string;
  script: string;
};

type ScriptSave = {
  script: string;
  replacements: Array<{ word: string; replacement: string }>;
};

const episodeColumns = "raw_text, script";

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
  console.log(`save script banned words test skipped; missing env: ${missing.join(", ")}`);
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

function quietToken(existing: string[], suffix: string): string {
  const taken = new Set(existing);
  let token = `${suffix}quiet`;
  while (taken.has(token)) {
    token = `${token}q`;
  }
  return token;
}

test.skipIf(missing.length > 0)(
  "a script save replaces a banned word, refuses one with no replacement, and stays quiet when nothing matches",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const other = await signIn(env.STORY_ORG_OTHER_EMAIL, env.STORY_ORG_OTHER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);
    const addedIds: string[] = [];
    let styleId = "";
    let styleName = "";

    try {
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

      const suffix = crypto.randomUUID().replace(/-/g, "");
      const cat = `${suffix}cat`;
      const feline = `${suffix}feline`;
      const nope = `${suffix}nope`;
      const red = `${suffix}red`;
      const ok = `${suffix}ok`;
      const redWord = `${suffix}red word`;

      const listed = await owner.from("banned_words").select("word");
      expect(listed.error).toBeNull();
      const existingWords = ((listed.data ?? []) as Array<{ word: string }>).map((row) => row.word);
      const quiet = quietToken(existingWords, suffix);
      const rawParagraph = "Once upon a time.";

      styleName = `Ink wash ${suffix}`;
      const addedStyle = await owner.rpc("add_visual_style", {
        name: styleName,
        prompt_fragment: `flat ink wash, no text, ${suffix}`,
      });
      expect(addedStyle.error).toBeNull();
      expect(typeof addedStyle.data).toBe("string");
      styleId = addedStyle.data as string;

      const created = await member.rpc("create_project", {
        name: `Story 2.4 ${suffix}`,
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
        .select("id")
        .eq("season_id", seasonId)
        .order("position", { ascending: true });
      expect(episodeRead.error).toBeNull();
      const episodeId = (episodeRead.data?.[0] as { id: string } | undefined)?.id;
      expect(episodeId).toBeTruthy();

      const savedRaw = await member.rpc("save_episode_raw", {
        episode_id: episodeId,
        raw_text: rawParagraph,
      });
      expect(savedRaw.error).toBeNull();

      const savedQuiet = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: quiet,
      });
      expect(savedQuiet.error).toBeNull();
      expect(savedQuiet.data).toEqual({ script: quiet, replacements: [] });

      async function addWord(word: string, replacement: string | null) {
        const added = await owner.rpc("add_banned_word", { word, replacement });
        expect(added.error).toBeNull();
        const read = await owner.from("banned_words").select("id").eq("word", word).maybeSingle();
        expect(read.error).toBeNull();
        const id = (read.data as { id: string } | null)?.id;
        expect(id).toBeTruthy();
        addedIds.push(id as string);
      }

      await addWord(cat, feline);
      await addWord(nope, null);
      await addWord(red, ok);
      await addWord(redWord, null);

      const catSentence = `The ${cat} sat.`;
      const felineSentence = `The ${feline} sat.`;
      const savedCat = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: catSentence,
      });
      expect(savedCat.error).toBeNull();
      expect(savedCat.data).toEqual({
        script: felineSentence,
        replacements: [{ word: cat, replacement: feline }],
      } satisfies ScriptSave);

      const afterCat = await member
        .from("episodes")
        .select(episodeColumns)
        .eq("id", episodeId)
        .maybeSingle();
      expect(afterCat.error).toBeNull();
      const afterCatRow = afterCat.data as EpisodeRow;
      expect(afterCatRow.script).toBe(felineSentence);
      expect(afterCatRow.raw_text).toBe(rawParagraph);

      const catalog = `The ${suffix}catalog sat.`;
      const savedCatalog = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: catalog,
      });
      expect(savedCatalog.error).toBeNull();
      expect(savedCatalog.data).toEqual({ script: catalog, replacements: [] });
      const afterCatalog = await member.from("episodes").select("script").eq("id", episodeId).maybeSingle();
      expect(afterCatalog.error).toBeNull();
      expect((afterCatalog.data as { script: string }).script).toBe(catalog);

      const differentCase = `The ${suffix}Cat sat.`;
      const savedCase = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: differentCase,
      });
      expect(savedCase.error).toBeNull();
      expect(savedCase.data).toEqual({ script: differentCase, replacements: [] });

      const possessive = `The ${cat}'s tail.`;
      const savedPossessive = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: possessive,
      });
      expect(savedPossessive.error).toBeNull();
      expect(savedPossessive.data).toEqual({ script: possessive, replacements: [] });

      const twice = `The ${cat}, twice ${cat}.`;
      const twiceReplaced = `The ${feline}, twice ${feline}.`;
      const savedTwice = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: twice,
      });
      expect(savedTwice.error).toBeNull();
      expect(savedTwice.data).toEqual({
        script: twiceReplaced,
        replacements: [{ word: cat, replacement: feline }],
      });

      const blocked = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: `The ${nope} sat.`,
      });
      expect(blocked.data).toBeNull();
      expect(blocked.error?.message ?? "").toContain(`banned_word:${nope}`);
      const afterBlock = await member.from("episodes").select(episodeColumns).eq("id", episodeId).maybeSingle();
      expect(afterBlock.error).toBeNull();
      const afterBlockRow = afterBlock.data as EpisodeRow;
      expect(afterBlockRow.script).toBe(twiceReplaced);
      expect(afterBlockRow.raw_text).toBe(rawParagraph);

      const blockedPhrase = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: redWord,
      });
      expect(blockedPhrase.data).toBeNull();
      expect(blockedPhrase.error?.message ?? "").toContain(`banned_word:${redWord}`);
      const afterPhrase = await member.from("episodes").select("script").eq("id", episodeId).maybeSingle();
      expect(afterPhrase.error).toBeNull();
      expect((afterPhrase.data as { script: string }).script).toBe(twiceReplaced);
      expect((afterPhrase.data as { script: string }).script).not.toBe(ok);

      const otherRows = await other.from("banned_words").select("id");
      expect(otherRows.error).toBeNull();
      const otherIds = ((otherRows.data ?? []) as Array<{ id: string }>).map((row) => row.id);
      for (const id of addedIds) {
        expect(otherIds).not.toContain(id);
      }

      const otherSave = await other.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: `The ${cat} sat.`,
      });
      expect(otherSave.data).toBeNull();
      expect(otherSave.error).not.toBeNull();
      expect(otherSave.error?.message ?? "").toMatch(/episode_not_found|forbidden/);

      const openJobs = await member
        .from("jobs")
        .select("id")
        .eq("episode_id", episodeId)
        .in("status", ["queued", "running"]);
      expect(openJobs.error).toBeNull();
      expect(openJobs.data ?? []).toEqual([]);
    } finally {
      try {
        for (const id of addedIds) {
          const removed = await owner.rpc("remove_banned_word", { word_id: id });
          if (removed.error) {
            throw new Error(removed.error.message);
          }
        }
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
    }
  },
  120_000,
);
