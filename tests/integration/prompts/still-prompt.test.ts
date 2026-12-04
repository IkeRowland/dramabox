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

const shootingScript = "Lin Xiaoyu walks into the room and stops.";
const firstPassage = "A front-face close-up and three equal-height full-body views.";
const secondPassage = "One object on a white background.";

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
  console.log(`still prompt test skipped; missing env: ${missing.join(", ")}`);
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
  table: "jobs",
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
  "a planted still prompt stores the fragment and then replaces it",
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
        name: `Story 2.11 ${suffix}`,
        aspect_ratio: "9:16",
        visual_style_id: styleId,
      });
    expect(created.error).toBeNull();
    expect(typeof created.data).toBe("string");
    const projectId = created.data as string;

    const project = await member
      .from("projects")
      .select("visual_style_id")
      .eq("id", projectId)
      .maybeSingle();
    expect(project.error).toBeNull();
    const visualStyleId = (project.data as { visual_style_id?: string } | null)?.visual_style_id;
    expect(visualStyleId).toBeTruthy();

    const style = await member
      .from("visual_styles")
      .select("prompt_fragment")
      .eq("id", visualStyleId)
      .maybeSingle();
    expect(style.error).toBeNull();
    const fragment = ((style.data as { prompt_fragment?: string } | null)?.prompt_fragment ?? "").trim();
    expect(fragment).not.toBe("");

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
    const first = (episodeRead.data ?? [])[0] as { id: string } | undefined;
    expect(first).toBeTruthy();
    if (!first) return;

    const saved = await member.rpc("save_episode_script", {
      episode_id: first.id,
      script_text: shootingScript,
    });
    expect(saved.error).toBeNull();
    expect(shootingScript.includes("Reversal: ")).toBe(false);

    const jobsBefore = await countExact(member, "jobs", { episode_id: first.id });
    const unlocked = await member.rpc("enqueue_still_prompt", {
      episode_id: first.id,
      asset_id: crypto.randomUUID(),
    });
    expect(unlocked.data).toBeNull();
    expect(unlocked.error?.message ?? "").toContain("script_unlocked");
    expect(await countExact(member, "jobs", { episode_id: first.id })).toBe(jobsBefore);

    const locked = await member.rpc("lock_episode_script", {
      episode_id: first.id,
      confirm_repeat: false,
    });
    expect(locked.error).toBeNull();

    const plantedExtract = await member.rpc("insert_job", {
      episode_id: first.id,
      stage: "extract",
      status: "recoverable",
      amount_usd: null,
      credit_charge: 1.5,
      output_path: null,
      extract_kind: "character",
    });
    expect(plantedExtract.error).toBeNull();
    expect(typeof plantedExtract.data).toBe("string");

    const extracted = await member.rpc("apply_extract_result", {
      job_id: plantedExtract.data,
      status: "succeeded",
      amount_usd: 0.25,
      provider_billed: true,
      failure_code: null,
      failure_reason: null,
      void_debit: false,
      writes: [
        {
          action: "insert",
          assetId: null,
          kind: "character",
          name: "Lin Xiaoyu",
          facts: {
            role: "protagonist",
            appearance: "A narrow face.",
            styling: "A grey coat.",
          },
        },
      ],
      added_facts: [],
    });
    expect(extracted.error).toBeNull();

    const createdAssets = await member
      .from("assets")
      .select("id, facts")
      .eq("project_id", projectId)
      .eq("kind", "character")
      .eq("name", "Lin Xiaoyu")
      .is("deleted_at", null);
    expect(createdAssets.error).toBeNull();
    const asset = (createdAssets.data ?? [])[0] as
      | { id: string; facts: { appearance?: string } }
      | undefined;
    expect(asset?.id).toBeTruthy();
    if (!asset) return;
    expect(asset.facts.appearance).toBe("A narrow face.");

    const planted = await member.rpc("insert_job", {
      episode_id: first.id,
      stage: "prompt",
      status: "recoverable",
      amount_usd: null,
      credit_charge: 1.5,
      output_path: null,
      extract_kind: null,
      asset_id: asset.id,
    });
    expect(planted.error).toBeNull();
    expect(typeof planted.data).toBe("string");
    const promptJobId = planted.data as string;

    const applied = await member.rpc("apply_still_prompt_result", {
      job_id: promptJobId,
      status: "succeeded",
      amount_usd: 0.25,
      provider_billed: true,
      failure_code: null,
      failure_reason: null,
      void_debit: false,
      passage: firstPassage,
    });
    expect(applied.error).toBeNull();
    expect(applied.data).toBe(promptJobId);

    const firstRead = await member
      .from("assets")
      .select("prompt, prompt_stale, facts")
      .eq("id", asset.id)
      .maybeSingle();
    expect(firstRead.error).toBeNull();
    const firstRow = firstRead.data as {
      prompt: string;
      prompt_stale: boolean;
      facts: { appearance?: string };
    };
    expect(firstRow.prompt).toBe(`${fragment}\n${firstPassage}`);
    expect(firstRow.prompt_stale).toBe(false);
    expect(firstRow.facts.appearance).toBe("A narrow face.");

    const plantedAgain = await member.rpc("insert_job", {
      episode_id: first.id,
      stage: "prompt",
      status: "recoverable",
      amount_usd: null,
      credit_charge: 1.5,
      output_path: null,
      extract_kind: null,
      asset_id: asset.id,
    });
    expect(plantedAgain.error).toBeNull();
    const secondJobId = plantedAgain.data as string;

    const replaced = await member.rpc("apply_still_prompt_result", {
      job_id: secondJobId,
      status: "succeeded",
      amount_usd: 0.25,
      provider_billed: true,
      failure_code: null,
      failure_reason: null,
      void_debit: false,
      passage: secondPassage,
    });
    expect(replaced.error).toBeNull();

    const blankJob = await member.rpc("insert_job", {
      episode_id: first.id,
      stage: "prompt",
      status: "recoverable",
      amount_usd: null,
      credit_charge: 1.5,
      output_path: null,
      extract_kind: null,
      asset_id: asset.id,
    });
    expect(blankJob.error).toBeNull();

    const blank = await member.rpc("apply_still_prompt_result", {
      job_id: blankJob.data,
      status: "succeeded",
      amount_usd: 0.25,
      provider_billed: true,
      failure_code: null,
      failure_reason: null,
      void_debit: false,
      passage: "   ",
    });
    expect(blank.data).toBeNull();
    expect(blank.error?.message ?? "").toContain("blank_prompt");

    const secondRead = await member
      .from("assets")
      .select("prompt, prompt_stale, facts")
      .eq("id", asset.id)
      .maybeSingle();
    expect(secondRead.error).toBeNull();
    const secondRow = secondRead.data as {
      prompt: string;
      prompt_stale: boolean;
      facts: { appearance?: string };
    };
    expect(secondRow.prompt).toBe(`${fragment}\n${secondPassage}`);
    expect(secondRow.prompt_stale).toBe(false);
    expect(secondRow.facts.appearance).toBe("A narrow face.");

    const refusedEnqueue = await other.rpc("enqueue_still_prompt", {
      episode_id: first.id,
      asset_id: asset.id,
    });
    expect(refusedEnqueue.data).toBeNull();
    expect(refusedEnqueue.error?.message ?? "").toContain("episode_not_found");

    const refusedApply = await other.rpc("apply_still_prompt_result", {
      job_id: promptJobId,
      status: "succeeded",
      amount_usd: 0.25,
      provider_billed: true,
      failure_code: null,
      failure_reason: null,
      void_debit: false,
      passage: firstPassage,
    });
    expect(refusedApply.data).toBeNull();
    expect(refusedApply.error?.message ?? "").toContain("job_not_found");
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
  60_000,
);
