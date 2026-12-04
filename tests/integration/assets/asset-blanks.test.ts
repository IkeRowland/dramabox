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

type BlankRow = { asset_id: string; field: string; status: string; decision: string | null };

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
  console.log(`asset blanks test skipped; missing env: ${missing.join(", ")}`);
}

async function signIn(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(error?.message ?? "Sign-in failed");
  return client;
}

async function organizationIds(client: SupabaseClient): Promise<string[]> {
  const { data, error } = await client.from("organizations").select("id");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
}

async function countJobs(client: SupabaseClient, episodeId: string, stage: string): Promise<number> {
  const read = await client
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("episode_id", episodeId)
    .eq("stage", stage);
  if (read.error) throw new Error(read.error.message);
  return read.count ?? 0;
}

async function ensureOrganization(client: SupabaseClient, name: string): Promise<string> {
  const existing = await organizationIds(client);
  if (existing.length > 1) throw new Error("Expected at most one organization for this account");
  if (existing.length === 1) return existing[0];
  const created = await client.rpc("create_organization", { name });
  if (created.error) throw new Error(created.error.message);
  const ids = await organizationIds(client);
  if (ids.length !== 1) throw new Error("Organization was not created");
  return ids[0];
}

function characterWrite(name: string, appearance: string) {
  return {
    action: "insert",
    assetId: null,
    kind: "character",
    name,
    facts: { role: "protagonist", appearance, styling: "A grey coat." },
  };
}

function sceneWrite(name: string, location: string, site: string, materials: string) {
  return {
    action: "insert",
    assetId: null,
    kind: "scene",
    name,
    facts: {
      location,
      time: "Day",
      description: "An empty room.",
      lighting: "Noon",
      place: "Lagos",
      light: "hard noon",
      ground: "red dust",
      movement: "people walk",
      distinguish: "the lagoon stays",
      site,
      kind: "home",
      materials,
      condition: "kept",
      side: "interior",
    },
  };
}

test.skipIf(missing.length > 0)(
  "extraction opens a blank only for a physical field the script left out",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const other = await signIn(env.STORY_ORG_OTHER_EMAIL, env.STORY_ORG_OTHER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);
    const ownerOrgId = await ensureOrganization(owner, "Owner organization");
    const otherOrgId = await ensureOrganization(other, "Other organization");
    expect(ownerOrgId).not.toBe(otherOrgId);
    const memberOrgs = await organizationIds(member);
    if (memberOrgs.length === 0) {
      const invited = await owner.rpc("invite_member", { member_email: env.STORY_ORG_MEMBER_EMAIL });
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
      styleId = addedStyle.data as string;

      const created = await member.rpc("create_project", {
        name: `Story 2.21 ${suffix}`,
        aspect_ratio: "9:16",
        visual_style_id: styleId,
      });
      expect(created.error).toBeNull();
      const projectId = created.data as string;
      const seasonRead = await member.from("seasons").select("id").eq("project_id", projectId);
      expect(seasonRead.error).toBeNull();
      const seasonId = (seasonRead.data?.[0] as { id: string } | undefined)?.id;
      expect(seasonId).toBeTruthy();
      const episodeRead = await member.from("episodes").select("id").eq("season_id", seasonId);
      expect(episodeRead.error).toBeNull();
      const episodeId = (episodeRead.data?.[0] as { id: string } | undefined)?.id;
      expect(episodeId).toBeTruthy();
      if (!episodeId) return;

      const saved = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: "Lin walks into the room.",
      });
      expect(saved.error).toBeNull();
      const locked = await member.rpc("lock_episode_script", { episode_id: episodeId, confirm_repeat: false });
      expect(locked.error).toBeNull();

      const characterJob = await member.rpc("insert_job", {
        episode_id: episodeId,
        stage: "extract",
        status: "recoverable",
        amount_usd: null,
        credit_charge: 1.5,
        output_path: null,
        extract_kind: "character",
      });
      expect(characterJob.error).toBeNull();
      const applied = await member.rpc("apply_extract_result", {
        job_id: characterJob.data,
        status: "succeeded",
        amount_usd: 0.25,
        provider_billed: true,
        failure_code: null,
        failure_reason: null,
        void_debit: false,
        writes: [
          characterWrite("Lin Xiaoyu", "A young woman of lean build."),
          characterWrite("Ada", "A young woman with black hair and a lean build."),
        ],
        added_facts: [],
      });
      expect(applied.error).toBeNull();

      const assets = await member
        .from("assets")
        .select("id, name, facts")
        .eq("project_id", projectId)
        .eq("kind", "character")
        .is("deleted_at", null);
      expect(assets.error).toBeNull();
      const characters = (assets.data ?? []) as Array<{ id: string; name: string; facts: { appearance?: string } }>;
      const lin = characters.find((row) => row.name === "Lin Xiaoyu");
      const ada = characters.find((row) => row.name === "Ada");
      expect(lin?.id).toBeTruthy();
      expect(ada?.id).toBeTruthy();
      if (!lin || !ada) return;
      expect(lin.facts.appearance).toBe("A young woman of lean build.");

      const blanks = await member
        .from("asset_blanks")
        .select("asset_id, field, status, decision")
        .in("asset_id", [lin.id, ada.id]);
      expect(blanks.error).toBeNull();
      const rows = (blanks.data ?? []) as BlankRow[];
      expect(rows.filter((row) => row.asset_id === ada.id)).toEqual([]);
      expect(rows.filter((row) => row.asset_id === lin.id)).toEqual([
        { asset_id: lin.id, field: "hair", status: "open", decision: null },
      ]);

      const hidden = await other.from("asset_blanks").select("field").eq("asset_id", lin.id);
      expect(hidden.error).toBeNull();
      expect(hidden.data ?? []).toEqual([]);

      const again = await member.rpc("insert_job", {
        episode_id: episodeId,
        stage: "extract",
        status: "recoverable",
        amount_usd: null,
        credit_charge: 1.5,
        output_path: null,
        extract_kind: "character",
      });
      expect(again.error).toBeNull();
      const reapplied = await member.rpc("apply_extract_result", {
        job_id: again.data,
        status: "succeeded",
        amount_usd: 0.25,
        provider_billed: true,
        failure_code: null,
        failure_reason: null,
        void_debit: false,
        writes: [
          {
            action: "update",
            assetId: lin.id,
            kind: "character",
            name: "Lin Xiaoyu",
            facts: {
              role: "protagonist",
              appearance: "A young woman of lean build.",
              styling: "A grey coat.",
            },
          },
        ],
        added_facts: [],
      });
      expect(reapplied.error).toBeNull();
      const after = await member
        .from("asset_blanks")
        .select("asset_id, field, status, decision")
        .eq("asset_id", lin.id);
      expect(after.error).toBeNull();
      expect(after.data).toEqual([{ asset_id: lin.id, field: "hair", status: "open", decision: null }]);

      const promptsBefore = await countJobs(member, episodeId, "prompt");
      const sheetsBefore = await countJobs(member, episodeId, "sheet");
      const refusedPrompt = await member.rpc("enqueue_still_prompt", {
        episode_id: episodeId,
        asset_id: lin.id,
      });
      expect(refusedPrompt.data).toBeNull();
      expect(refusedPrompt.error?.message ?? "").toContain("Decide the open facts first.");
      expect(refusedPrompt.error?.message ?? "").toContain("hair");
      expect(await countJobs(member, episodeId, "prompt")).toBe(promptsBefore);

      const decided = await member.rpc("decide_asset_blank", {
        episode_id: episodeId,
        asset_id: lin.id,
        field: "hair",
        decision: "short black hair",
      });
      expect(decided.error).toBeNull();
      expect(typeof decided.data).toBe("string");
      expect(await countJobs(member, episodeId, "prompt")).toBe(promptsBefore);
      expect(await countJobs(member, episodeId, "sheet")).toBe(sheetsBefore);
      expect(await countJobs(member, episodeId, "still")).toBe(0);

      const savedHair = await member.from("assets").select("facts").eq("id", lin.id).maybeSingle();
      expect(savedHair.error).toBeNull();
      const savedAppearance = (savedHair.data as { facts?: { appearance?: string } } | null)?.facts?.appearance ?? "";
      expect(savedAppearance).toBe("A young woman of lean build.\nshort black hair");
      const decidedRow = await member
        .from("asset_blanks")
        .select("field, status, decision")
        .eq("asset_id", lin.id);
      expect(decidedRow.error).toBeNull();
      expect(decidedRow.data).toEqual([{ field: "hair", status: "decided", decision: "short black hair" }]);

      const accepted = await member.rpc("enqueue_still_prompt", {
        episode_id: episodeId,
        asset_id: lin.id,
      });
      const acceptedMessage = accepted.error?.message ?? "";
      expect(acceptedMessage).not.toContain("Decide the open facts first.");
      if (accepted.error) {
        expect(acceptedMessage).toContain("below_cost");
        expect(await countJobs(member, episodeId, "prompt")).toBe(promptsBefore);
      } else {
        expect(typeof accepted.data).toBe("string");
        expect(await countJobs(member, episodeId, "prompt")).toBe(promptsBefore + 1);
      }

      const modelAppearance = "A young woman of lean build.";
      expect(modelAppearance.includes("short black hair")).toBe(false);
      const third = await member.rpc("insert_job", {
        episode_id: episodeId,
        stage: "extract",
        status: "recoverable",
        amount_usd: null,
        credit_charge: 1.5,
        output_path: null,
        extract_kind: "character",
      });
      expect(third.error).toBeNull();
      const modelApplied = await member.rpc("apply_extract_result", {
        job_id: third.data,
        status: "succeeded",
        amount_usd: 0.25,
        provider_billed: true,
        failure_code: null,
        failure_reason: null,
        void_debit: false,
        writes: [
          {
            action: "update",
            assetId: lin.id,
            kind: "character",
            name: "Lin Xiaoyu",
            facts: {
              role: "protagonist",
              appearance: modelAppearance,
              styling: "A grey coat.",
            },
          },
        ],
        added_facts: [],
      });
      expect(modelApplied.error).toBeNull();
      const kept = await member.from("assets").select("facts").eq("id", lin.id).maybeSingle();
      expect(kept.error).toBeNull();
      expect((kept.data as { facts?: { appearance?: string } } | null)?.facts?.appearance).toBe(
        "A young woman of lean build.\nshort black hair",
      );
      const keptBlank = await member
        .from("asset_blanks")
        .select("field, status, decision")
        .eq("asset_id", lin.id);
      expect(keptBlank.error).toBeNull();
      expect(keptBlank.data).toEqual([{ field: "hair", status: "decided", decision: "short black hair" }]);

      const sceneJob = await member.rpc("insert_job", {
        episode_id: episodeId,
        stage: "extract",
        status: "recoverable",
        amount_usd: null,
        credit_charge: 1.5,
        output_path: null,
        extract_kind: "scene",
      });
      expect(sceneJob.error).toBeNull();
      const scenes = await member.rpc("apply_extract_result", {
        job_id: sceneJob.data,
        status: "succeeded",
        amount_usd: 0.25,
        provider_billed: true,
        failure_code: null,
        failure_reason: null,
        void_debit: false,
        writes: [
          sceneWrite("INT. Lin's room · Day", "INT. Lin's room", "Lin's home", ""),
          sceneWrite("INT. Ada's room · Day", "INT. Ada's room", "Ada's home", "teak panels"),
        ],
        added_facts: [],
      });
      expect(scenes.error).toBeNull();

      const sceneAssets = await member
        .from("assets")
        .select("id, name, site_id")
        .eq("project_id", projectId)
        .eq("kind", "scene")
        .is("deleted_at", null);
      expect(sceneAssets.error).toBeNull();
      const sceneRows = (sceneAssets.data ?? []) as Array<{ id: string; name: string; site_id: string | null }>;
      const linRoom = sceneRows.find((row) => row.name === "INT. Lin's room · Day");
      const adaRoom = sceneRows.find((row) => row.name === "INT. Ada's room · Day");
      expect(linRoom?.site_id).toBeTruthy();
      expect(adaRoom?.site_id).toBeTruthy();
      if (!linRoom?.site_id || !adaRoom?.site_id) return;

      const sites = await member.from("sites").select("id, materials").in("id", [linRoom.site_id, adaRoom.site_id]);
      expect(sites.error).toBeNull();
      const siteRows = (sites.data ?? []) as Array<{ id: string; materials: string }>;
      expect(siteRows.find((row) => row.id === linRoom.site_id)?.materials).toBe("");
      expect(siteRows.find((row) => row.id === adaRoom.site_id)?.materials).toBe("teak panels");

      const sceneBlanks = await member
        .from("asset_blanks")
        .select("asset_id, field, status, decision")
        .in("asset_id", [linRoom.id, adaRoom.id]);
      expect(sceneBlanks.error).toBeNull();
      expect(sceneBlanks.data).toEqual([
        { asset_id: linRoom.id, field: "materials", status: "open", decision: null },
      ]);

      const promptsAtScene = await countJobs(member, episodeId, "prompt");
      const refusedScene = await member.rpc("enqueue_still_prompt", {
        episode_id: episodeId,
        asset_id: linRoom.id,
      });
      expect(refusedScene.data).toBeNull();
      expect(refusedScene.error?.message ?? "").toContain("Decide the open facts first.");
      expect(refusedScene.error?.message ?? "").toContain("materials");
      expect(await countJobs(member, episodeId, "prompt")).toBe(promptsAtScene);

      const decidedMaterials = await member.rpc("decide_asset_blank", {
        episode_id: episodeId,
        asset_id: linRoom.id,
        field: "materials",
        decision: "white clay walls",
      });
      expect(decidedMaterials.error).toBeNull();
      expect(await countJobs(member, episodeId, "prompt")).toBe(promptsAtScene);
      const materialsNow = await member.from("sites").select("materials").eq("id", linRoom.site_id).maybeSingle();
      expect(materialsNow.error).toBeNull();
      expect((materialsNow.data as { materials?: string } | null)?.materials).toBe("white clay walls");
      const materialsBlank = await member
        .from("asset_blanks")
        .select("field, status, decision")
        .eq("asset_id", linRoom.id);
      expect(materialsBlank.error).toBeNull();
      expect(materialsBlank.data).toEqual([
        { field: "materials", status: "decided", decision: "white clay walls" },
      ]);
    } finally {
      if (styleId !== "") {
        const retired = await owner.rpc("retire_visual_style", { style_id: styleId });
        if (retired.error) throw new Error(retired.error.message);
      }
    }
  },
  60_000,
);
