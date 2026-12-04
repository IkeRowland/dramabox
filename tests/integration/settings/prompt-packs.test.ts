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

type ProjectRow = {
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
  console.log(`prompt packs test skipped; missing env: ${missing.join(", ")}`);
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

function raised(error: { message: string } | null): string {
  return (error?.message ?? "").trim();
}

async function countExact(
  client: SupabaseClient,
  table: "ledger_entries" | "jobs",
  organizationId: string,
): Promise<number> {
  let query = client
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("organization_id", organizationId);
  if (table === "ledger_entries") query = query.eq("kind", "debit");
  const read = await query;
  if (read.error) throw new Error(read.error.message);
  return read.count ?? 0;
}

test.skipIf(missing.length > 0)(
  "an owner edits a prompt pack, a member chooses it, and deleting it leaves the saved script",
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

    const suffix = crypto.randomUUID();
    const packName = `House ${suffix}`;
    const created = await owner.client.rpc("create_prompt_pack", {
      name: `  ${packName}  `,
      body: "  Write in short lines.  ",
    });
    expect(raised(created.error)).toBe("");
    expect(typeof created.data).toBe("string");
    const packId = created.data as string;

    const stored = await owner.client
      .from("prompt_packs")
      .select("id, organization_id, name, body")
      .eq("id", packId)
      .single();
    expect(stored.error).toBeNull();
    const pack = stored.data as {
      id: string;
      organization_id: string;
      name: string;
      body: string;
    };
    expect(pack.name).toBe(packName);
    expect(pack.body).toBe("Write in short lines.");
    expect(pack.organization_id).toBe(ownerOrgId);

    const memberCreate = await member.client.rpc("create_prompt_pack", {
      name: `Member ${suffix}`,
      body: "Write in short lines.",
    });
    expect(raised(memberCreate.error)).toBe("not_owner");
    const memberUpdate = await member.client.rpc("update_prompt_pack", {
      pack_id: packId,
      name: packName,
      body: "Member edit",
    });
    expect(raised(memberUpdate.error)).toBe("not_owner");
    const memberDelete = await member.client.rpc("delete_prompt_pack", {
      pack_id: packId,
    });
    expect(raised(memberDelete.error)).toBe("not_owner");

    const stillThere = await owner.client
      .from("prompt_packs")
      .select("id, body")
      .eq("id", packId)
      .single();
    expect(stillThere.error).toBeNull();
    expect((stillThere.data as { body: string }).body).toBe("Write in short lines.");

    const otherRead = await other.client.from("prompt_packs").select("id").eq("id", packId);
    expect(otherRead.error).toBeNull();
    expect(otherRead.data ?? []).toEqual([]);
    const otherDelete = await other.client.rpc("delete_prompt_pack", { pack_id: packId });
    expect(raised(otherDelete.error)).toBe("forbidden");

    const updated = await owner.client.rpc("update_prompt_pack", {
      pack_id: packId,
      name: packName,
      body: "Write in short scenes.",
    });
    expect(raised(updated.error)).toBe("");
    const afterUpdate = await owner.client
      .from("prompt_packs")
      .select("name, body, organization_id")
      .eq("id", packId)
      .single();
    expect(afterUpdate.error).toBeNull();
    expect(afterUpdate.data).toEqual({
      name: packName,
      body: "Write in short scenes.",
      organization_id: ownerOrgId,
    });

    const named = await owner.client.from("prompt_packs").select("id").eq("name", packName);
    expect(named.error).toBeNull();
    expect(named.data ?? []).toHaveLength(1);
    const duplicate = await owner.client.rpc("create_prompt_pack", {
      name: packName,
      body: "Another body",
    });
    expect(raised(duplicate.error)).toBe("duplicate_prompt_pack");
    const namedAfter = await owner.client.from("prompt_packs").select("id").eq("name", packName);
    expect(namedAfter.error).toBeNull();
    expect(namedAfter.data ?? []).toHaveLength(1);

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

      const projectCreated = await member.client.rpc("create_project", {
        name: `Story 2.8 ${suffix}`,
        aspect_ratio: "16:9",
        visual_style_id: styleId,
      });
    expect(projectCreated.error).toBeNull();
    expect(typeof projectCreated.data).toBe("string");
    const projectId = projectCreated.data as string;

    const projectRead = await member.client
      .from("projects")
      .select(
        "id, organization_id, name, aspect_ratio, prompt_pack_id, visual_style_id, genre, logline, cover_path",
      )
      .eq("id", projectId)
      .single();
    expect(projectRead.error).toBeNull();
    const project = projectRead.data as ProjectRow;
    expect(project.prompt_pack_id).toBeNull();

    const debitsBefore = await countExact(member.client, "ledger_entries", project.organization_id);
    const jobsBefore = await countExact(member.client, "jobs", project.organization_id);

    const chosen = await member.client.rpc("set_project_prompt_pack", {
      project_id: projectId,
      prompt_pack_id: packId,
    });
    expect(raised(chosen.error)).toBe("");
    const withPack = await member.client
      .from("projects")
      .select(
        "id, organization_id, name, aspect_ratio, prompt_pack_id, visual_style_id, genre, logline, cover_path",
      )
      .eq("id", projectId)
      .single();
    expect(withPack.error).toBeNull();
    const chosenProject = withPack.data as ProjectRow;
    expect(chosenProject.prompt_pack_id).toBe(packId);
    expect(chosenProject.name).toBe(project.name);
    expect(chosenProject.aspect_ratio).toBe(project.aspect_ratio);
    expect(chosenProject.visual_style_id).toBe(project.visual_style_id);
    expect(chosenProject.genre).toBe(project.genre);
    expect(chosenProject.logline).toBe(project.logline);
    expect(chosenProject.cover_path).toBe(project.cover_path);

    const cleared = await member.client.rpc("set_project_prompt_pack", {
      project_id: projectId,
      prompt_pack_id: null,
    });
    expect(raised(cleared.error)).toBe("");
    const clearedRead = await member.client
      .from("projects")
      .select("prompt_pack_id")
      .eq("id", projectId)
      .single();
    expect(clearedRead.error).toBeNull();
    expect((clearedRead.data as { prompt_pack_id: string | null }).prompt_pack_id).toBeNull();

    const otherSet = await other.client.rpc("set_project_prompt_pack", {
      project_id: projectId,
      prompt_pack_id: packId,
    });
    expect(raised(otherSet.error)).not.toBe("");
    const otherPacks = await other.client.from("prompt_packs").select("id").eq("id", packId);
    expect(otherPacks.error).toBeNull();
    expect(otherPacks.data ?? []).toEqual([]);
    const afterOther = await member.client
      .from("projects")
      .select("prompt_pack_id")
      .eq("id", projectId)
      .single();
    expect((afterOther.data as { prompt_pack_id: string | null }).prompt_pack_id).toBeNull();

    const chosenAgain = await member.client.rpc("set_project_prompt_pack", {
      project_id: projectId,
      prompt_pack_id: packId,
    });
    expect(raised(chosenAgain.error)).toBe("");

    const seasonRead = await member.client.from("seasons").select("id").eq("project_id", projectId);
    expect(seasonRead.error).toBeNull();
    const seasonId = (seasonRead.data?.[0] as { id: string } | undefined)?.id;
    expect(seasonId).toBeTruthy();
    const episodeRead = await member.client
      .from("episodes")
      .select("id, raw_text")
      .eq("season_id", seasonId)
      .order("position", { ascending: true });
    expect(episodeRead.error).toBeNull();
    const episode = (episodeRead.data ?? [])[0] as { id: string; raw_text: string | null } | undefined;
    expect(episode).toBeTruthy();
    const episodeId = episode?.id ?? "";
    const rawBefore = episode?.raw_text ?? null;

    const scriptText = `Saved line ${suffix}.`;
    const savedScript = await member.client.rpc("save_episode_script", {
      episode_id: episodeId,
      script_text: scriptText,
    });
    expect(savedScript.error).toBeNull();
    const afterSave = await member.client
      .from("episodes")
      .select("script, raw_text")
      .eq("id", episodeId)
      .single();
    expect(afterSave.error).toBeNull();
    expect((afterSave.data as { raw_text: string | null }).raw_text).toBe(rawBefore);

    const removed = await owner.client.rpc("delete_prompt_pack", { pack_id: packId });
    expect(raised(removed.error)).toBe("");

    const episodeAfter = await member.client
      .from("episodes")
      .select("script, raw_text")
      .eq("id", episodeId)
      .single();
    expect(episodeAfter.error).toBeNull();
    expect(episodeAfter.data).toEqual({ script: scriptText, raw_text: rawBefore });

    const projectAfter = await member.client
      .from("projects")
      .select("prompt_pack_id")
      .eq("id", projectId)
      .single();
    expect(projectAfter.error).toBeNull();
    expect((projectAfter.data as { prompt_pack_id: string | null }).prompt_pack_id).toBeNull();

    const packGone = await owner.client.from("prompt_packs").select("id").eq("id", packId);
    expect(packGone.error).toBeNull();
    expect(packGone.data ?? []).toEqual([]);

    expect(await countExact(member.client, "ledger_entries", project.organization_id)).toBe(
      debitsBefore,
    );
    expect(await countExact(member.client, "jobs", project.organization_id)).toBe(jobsBefore);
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
