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
  console.log(`extract assets test skipped; missing env: ${missing.join(", ")}`);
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
  "a locked script binds one character and drops an empty prop list",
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
        name: `Story 2.10 ${suffix}`,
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
    if (!first) return;

    const saved = await member.rpc("save_episode_script", {
      episode_id: first.id,
      script_text: shootingScript,
    });
    expect(saved.error).toBeNull();
    expect(shootingScript.includes("Reversal: ")).toBe(false);

    const jobsBefore = await countExact(member, "jobs", { episode_id: first.id });
    const debitsBefore = await countExact(member, "ledger_entries", {
      organization_id: first.organization_id,
      kind: "debit",
    });

    const unlocked = await member.rpc("enqueue_extract", {
      episode_id: first.id,
      kind: "character",
    });
    expect(unlocked.data).toBeNull();
    expect(unlocked.error?.message ?? "").toContain("script_unlocked");
    expect(await countExact(member, "jobs", { episode_id: first.id })).toBe(jobsBefore);

    const refused = await other.rpc("enqueue_extract", {
      episode_id: first.id,
      kind: "character",
    });
    expect(refused.data).toBeNull();
    expect(refused.error?.message ?? "").toContain("episode_not_found");

    const locked = await member.rpc("lock_episode_script", {
      episode_id: first.id,
      confirm_repeat: false,
    });
    expect(locked.error).toBeNull();

    const planted = await member.rpc("insert_job", {
      episode_id: first.id,
      stage: "extract",
      status: "recoverable",
      amount_usd: null,
      credit_charge: 1.5,
      output_path: null,
      extract_kind: "character",
    });
    expect(planted.error).toBeNull();
    expect(typeof planted.data).toBe("string");
    const characterJobId = planted.data as string;

    const otherApply = await other.rpc("apply_extract_result", {
      job_id: characterJobId,
      status: "succeeded",
      amount_usd: 0.25,
      provider_billed: true,
      failure_code: null,
      failure_reason: null,
      void_debit: false,
      writes: [],
      added_facts: [],
    });
    expect(otherApply.data).toBeNull();
    expect(otherApply.error?.message ?? "").toContain("job_not_found");

    const applied = await member.rpc("apply_extract_result", {
      job_id: characterJobId,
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
            appearance: "A calm face.",
            styling: "A grey coat.",
          },
        },
      ],
      added_facts: [
        {
          kind: "wardrobe",
          subject: "Lin Xiaoyu",
          statement: "A grey coat.",
        },
      ],
    });
    expect(applied.error).toBeNull();
    expect(applied.data).toBe(characterJobId);

    const assets = await member
      .from("assets")
      .select("id, kind, name, prompt, sheet_approved_at, deleted_at")
      .eq("project_id", projectId)
      .is("deleted_at", null);
    expect(assets.error).toBeNull();
    const active = (assets.data ?? []) as Array<{
      id: string;
      kind: string;
      name: string;
      prompt: string;
      sheet_approved_at: string | null;
      deleted_at: string | null;
    }>;
    expect(active.filter((row) => row.kind === "character")).toEqual([
      expect.objectContaining({
        kind: "character",
        name: "Lin Xiaoyu",
        prompt: "",
        sheet_approved_at: null,
        deleted_at: null,
      }),
    ]);
    const character = active.find((row) => row.kind === "character");
    expect(character).toBeTruthy();

    const links = await member
      .from("episode_assets")
      .select("episode_id, asset_id")
      .eq("episode_id", first.id);
    expect(links.error).toBeNull();
    expect(links.data).toEqual([{ episode_id: first.id, asset_id: character?.id }]);

    const facts = await member
      .from("facts")
      .select("kind, subject, statement, still_true, source_episode_id")
      .eq("episode_id", first.id);
    expect(facts.error).toBeNull();
    expect(facts.data).toEqual([
      {
        kind: "wardrobe",
        subject: "Lin Xiaoyu",
        statement: "A grey coat.",
        still_true: true,
        source_episode_id: first.id,
      },
    ]);

    const propJob = await member.rpc("insert_job", {
      episode_id: first.id,
      stage: "extract",
      status: "recoverable",
      amount_usd: null,
      credit_charge: 1.5,
      output_path: null,
      extract_kind: "prop",
    });
    expect(propJob.error).toBeNull();
    const emptyProp = await member.rpc("apply_extract_result", {
      job_id: propJob.data,
      status: "succeeded",
      amount_usd: 0.25,
      provider_billed: true,
      failure_code: null,
      failure_reason: null,
      void_debit: false,
      writes: [],
      added_facts: [],
    });
    expect(emptyProp.error).toBeNull();

    const props = await member
      .from("assets")
      .select("id")
      .eq("project_id", projectId)
      .eq("kind", "prop")
      .is("deleted_at", null);
    expect(props.error).toBeNull();
    expect(props.data ?? []).toEqual([]);

    expect(
      await countExact(member, "ledger_entries", {
        organization_id: first.organization_id,
        kind: "debit",
      }),
    ).toBe(debitsBefore);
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
