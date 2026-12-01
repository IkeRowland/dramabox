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
    `preferences test skipped; missing env: ${missing.join(", ")}`,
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

async function themeOf(client: SupabaseClient, userId: string): Promise<string> {
  const { data, error } = await client
    .from("memberships")
    .select("theme")
    .eq("user_id", userId)
    .single();
  if (error) throw new Error(error.message);
  return (data as { theme: string }).theme;
}

function raised(error: { message: string } | null): string {
  return (error?.message ?? "").trim();
}

test.skipIf(missing.length > 0)(
  "theme, banned words, and visual styles stay inside the caller's organization",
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

    let wordId: string | null = null;

    try {
      const suffix = crypto.randomUUID();
      const word = `story-17-${suffix}`;
      const added = await owner.client.rpc("add_banned_word", {
        word,
        replacement: null,
      });
      expect(raised(added.error)).toBe("");

      const stored = await owner.client
        .from("banned_words")
        .select("id, organization_id, word, replacement")
        .eq("word", word)
        .single();
      expect(stored.error).toBeNull();
      const row = stored.data as {
        id: string;
        organization_id: string;
        word: string;
        replacement: string | null;
      };
      wordId = row.id;
      expect(row.word).toBe(word);
      expect(row.organization_id).toBe(ownerOrgId);
      expect(row.replacement).toBeNull();

      const memberAdd = await member.client.rpc("add_banned_word", {
        word: `member-${suffix}`,
        replacement: null,
      });
      expect(raised(memberAdd.error)).toBe("not_owner");
      const memberRemove = await member.client.rpc("remove_banned_word", {
        word_id: wordId,
      });
      expect(raised(memberRemove.error)).toBe("not_owner");

      const stillThere = await owner.client
        .from("banned_words")
        .select("id")
        .eq("id", wordId)
        .single();
      expect(stillThere.error).toBeNull();

      const otherRead = await other.client
        .from("banned_words")
        .select("id")
        .eq("id", wordId);
      expect(otherRead.error).toBeNull();
      expect(otherRead.data ?? []).toEqual([]);

      const otherRemove = await other.client.rpc("remove_banned_word", {
        word_id: wordId,
      });
      expect(raised(otherRemove.error)).not.toBe("");

      const removed = await owner.client.rpc("remove_banned_word", {
        word_id: wordId,
      });
      expect(raised(removed.error)).toBe("");
      const afterRemove = await owner.client
        .from("banned_words")
        .select("id")
        .eq("id", wordId);
      expect(afterRemove.error).toBeNull();
      expect(afterRemove.data ?? []).toEqual([]);
      wordId = null;

      const memberThemeBefore = await themeOf(member.client, member.userId);
      const ownerDark = await owner.client.rpc("set_member_theme", { theme: "dark" });
      expect(raised(ownerDark.error)).toBe("");
      expect(await themeOf(owner.client, owner.userId)).toBe("dark");
      expect(await themeOf(member.client, member.userId)).toBe(memberThemeBefore);

      const memberLight = await member.client.rpc("set_member_theme", { theme: "light" });
      expect(raised(memberLight.error)).toBe("");
      expect(await themeOf(member.client, member.userId)).toBe("light");
      expect(await themeOf(owner.client, owner.userId)).toBe("dark");

      const invalid = await owner.client.rpc("set_member_theme", { theme: "sepia" });
      expect(raised(invalid.error)).toBe("invalid_theme");
      expect(await themeOf(owner.client, owner.userId)).toBe("dark");

      const projectsBefore = await owner.client
        .from("projects")
        .select("id, visual_style_id");
      expect(projectsBefore.error).toBeNull();
      const beforeProjects = (projectsBefore.data ?? []) as Array<{
        id: string;
        visual_style_id: string;
      }>;
      const anchor = beforeProjects[0];
      expect(anchor).toBeTruthy();

      const nameA = `Style A ${suffix}`;
      const nameB = `Style B ${suffix}`;
      const first = await owner.client.rpc("add_visual_style", {
        name: nameA,
        prompt_fragment: `fragment a ${suffix}`,
      });
      expect(raised(first.error)).toBe("");
      const second = await owner.client.rpc("add_visual_style", {
        name: nameB,
        prompt_fragment: `fragment b ${suffix}`,
      });
      expect(raised(second.error)).toBe("");
      const firstId = first.data as string;
      const secondId = second.data as string;

      const projectsAfter = await owner.client.from("projects").select("id");
      expect(projectsAfter.error).toBeNull();
      const afterIds = new Set(
        ((projectsAfter.data ?? []) as Array<{ id: string }>).map((row) => row.id),
      );
      expect(afterIds.size).toBe(beforeProjects.length);

      const placed = await owner.client
        .from("visual_styles")
        .select("id, position, retired_at")
        .in("id", [firstId, secondId]);
      expect(placed.error).toBeNull();
      const positions = new Map(
        (
          (placed.data ?? []) as Array<{
            id: string;
            position: number | null;
            retired_at: string | null;
          }>
        ).map((row) => [row.id, row]),
      );
      const firstPosition = positions.get(firstId)?.position;
      const secondPosition = positions.get(secondId)?.position;
      expect(firstPosition).toEqual(expect.any(Number));
      expect(secondPosition).toEqual(expect.any(Number));

      const moved = await owner.client.rpc("move_visual_style", {
        style_id: secondId,
        direction: "up",
      });
      expect(raised(moved.error)).toBe("");
      const swapped = await owner.client
        .from("visual_styles")
        .select("id, position")
        .in("id", [firstId, secondId]);
      expect(swapped.error).toBeNull();
      const swappedPositions = new Map(
        ((swapped.data ?? []) as Array<{ id: string; position: number | null }>).map(
          (row) => [row.id, row.position],
        ),
      );
      expect(swappedPositions.get(secondId)).toBe(firstPosition);
      expect(swappedPositions.get(firstId)).toBe(secondPosition);

      const memberAddStyle = await member.client.rpc("add_visual_style", {
        name: `Member style ${suffix}`,
        prompt_fragment: `member fragment ${suffix}`,
      });
      expect(raised(memberAddStyle.error)).toBe("not_owner");
      const memberUpdate = await member.client.rpc("update_visual_style", {
        style_id: firstId,
        name: nameA,
        prompt_fragment: `fragment a ${suffix}`,
      });
      expect(raised(memberUpdate.error)).toBe("not_owner");
      const memberMove = await member.client.rpc("move_visual_style", {
        style_id: firstId,
        direction: "up",
      });
      expect(raised(memberMove.error)).toBe("not_owner");
      const memberRetire = await member.client.rpc("retire_visual_style", {
        style_id: firstId,
      });
      expect(raised(memberRetire.error)).toBe("not_owner");

      const unchanged = await owner.client
        .from("visual_styles")
        .select("id, position, name")
        .in("id", [firstId, secondId]);
      expect(unchanged.error).toBeNull();
      const unchangedPositions = new Map(
        (
          (unchanged.data ?? []) as Array<{
            id: string;
            position: number | null;
            name: string;
          }>
        ).map((row) => [row.id, row]),
      );
      expect(unchangedPositions.get(firstId)?.position).toBe(secondPosition);
      expect(unchangedPositions.get(secondId)?.position).toBe(firstPosition);
      expect(unchangedPositions.get(firstId)?.name).toBe(nameA);
      expect(unchangedPositions.get(secondId)?.name).toBe(nameB);

      const otherStyles = await other.client
        .from("visual_styles")
        .select("id")
        .in("id", [firstId, secondId]);
      expect(otherStyles.error).toBeNull();
      expect(otherStyles.data ?? []).toEqual([]);

      const retireFirst = await owner.client.rpc("retire_visual_style", {
        style_id: firstId,
      });
      expect(raised(retireFirst.error)).toBe("");
      const retireSecond = await owner.client.rpc("retire_visual_style", {
        style_id: secondId,
      });
      expect(raised(retireSecond.error)).toBe("");

      const retired = await owner.client
        .from("visual_styles")
        .select("id, retired_at, position")
        .in("id", [firstId, secondId]);
      expect(retired.error).toBeNull();
      const retiredRows = (retired.data ?? []) as Array<{
        id: string;
        retired_at: string | null;
        position: number | null;
      }>;
      expect(retiredRows).toHaveLength(2);
      for (const style of retiredRows) {
        expect(style.retired_at).not.toBeNull();
        expect(style.position).toBeNull();
      }

      if (anchor) {
        const reread = await owner.client
          .from("projects")
          .select("id, visual_style_id")
          .eq("id", anchor.id)
          .single();
        expect(reread.error).toBeNull();
        expect((reread.data as { visual_style_id: string }).visual_style_id).toBe(
          anchor.visual_style_id,
        );
      }
    } finally {
      const leftover = await owner.client.from("banned_words").select("id, word");
      for (const row of (leftover.data ?? []) as Array<{ id: string; word: string }>) {
        if (row.word.startsWith("story-17-")) {
          await owner.client.rpc("remove_banned_word", { word_id: row.id });
        }
      }
      await owner.client.rpc("set_member_theme", { theme: "system" });
      await member.client.rpc("set_member_theme", { theme: "system" });
    }
  },
  60_000,
);
