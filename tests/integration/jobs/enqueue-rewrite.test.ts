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

type CatalogPriceRow = {
  credit_price: unknown;
  latest_amount_usd: unknown;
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
  console.log(`enqueue rewrite test skipped; missing env: ${missing.join(", ")}`);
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

function finitePrice(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function quotableDraft(row: CatalogPriceRow): boolean {
  const price = finitePrice(row.credit_price);
  if (price === null || price <= 0) return false;
  if (row.latest_amount_usd === null) return true;
  const latest = finitePrice(row.latest_amount_usd);
  if (latest === null) return false;
  return price > latest;
}

test.skipIf(missing.length > 0)(
  "enqueue refuses empty raw and an empty catalog without inserting a job or a debit",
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
        name: `Story 2.2 ${suffix}`,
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
    expect(first.raw_text).toBe("");

    const jobsBefore = await countExact(member, "jobs", { episode_id: first.id });
    const debitsBefore = await countExact(member, "ledger_entries", {
      organization_id: first.organization_id,
      kind: "debit",
    });

    const emptyRewrite = await member.rpc("enqueue_rewrite", { episode_id: first.id });
    expect(emptyRewrite.data).toBeNull();
    expect(emptyRewrite.error?.message ?? "").toContain("raw_empty");
    expect(await countExact(member, "jobs", { episode_id: first.id })).toBe(jobsBefore);

    const novel = "Mara counted thirteen leaks before the tin roof went quiet.";
    const saved = await member.rpc("save_episode_raw", {
      episode_id: first.id,
      raw_text: novel,
    });
    expect(saved.error).toBeNull();

    const refused = await other.rpc("enqueue_rewrite", { episode_id: first.id });
    expect(refused.data).toBeNull();
    expect(refused.error?.message ?? "").toContain("episode_not_found");

    const catalog = await member
      .from("model_catalog")
      .select("credit_price, latest_amount_usd")
      .eq("modality", "chat")
      .eq("tier", "draft");
    if (catalog.error) throw new Error(catalog.error.message);
    const drafts = (catalog.data ?? []) as CatalogPriceRow[];
    if (drafts.length === 1 && quotableDraft(drafts[0])) {
      throw new Error("model_catalog already has one quotable chat draft row; enqueue was not called");
    }

    const route = await member
      .from("task_routes")
      .select("model_id")
      .eq("stage", "rewrite")
      .eq("tier", "draft")
      .maybeSingle();
    if (route.error) throw new Error(route.error.message);
    if (route.data) {
      throw new Error("a rewrite draft route is assigned; enqueue was not called");
    }

    const quoted = await member.rpc("enqueue_rewrite", { episode_id: first.id });
    expect(quoted.data).toBeNull();
    expect(quoted.error?.message ?? "").toContain("beats_not_accepted");

    expect(await countExact(member, "jobs", { episode_id: first.id })).toBe(jobsBefore);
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

    const episode = await member.from("episodes").select(episodeColumns).eq("id", first.id).maybeSingle();
    expect(episode.error).toBeNull();
    const stored = episode.data as EpisodeRow;
    expect(stored.raw_text).toBe(novel);
    expect(stored.script).toBe("");
    expect(stored.script_locked_at).toBeNull();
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
  30_000,
);
