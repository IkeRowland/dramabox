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
  console.log(`character speech test skipped; missing env: ${missing.join(", ")}`);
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

const appearance = "A young woman with black hair and a lean build.";

function characterWrite(
  name: string,
  speech: { speech_note?: string; speech_sample?: string } = {},
) {
  return {
    action: "insert" as const,
    assetId: null,
    kind: "character" as const,
    name,
    facts: {
      role: "protagonist",
      appearance,
      styling: "A grey coat.",
      ...speech,
    },
  };
}

function sceneWrite(location: string) {
  return {
    action: "insert" as const,
    assetId: null,
    kind: "scene" as const,
    name: `${location} · Day`,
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
      site: "Ada's home",
      kind: "home",
      materials: "teak panels",
      condition: "kept",
      side: "interior",
    },
  };
}

type SpeechRow = {
  id: string;
  name: string;
  kind: string;
  speech_note: string;
  speech_sample: string;
  voice_ref: string | null;
  facts: Record<string, string>;
};

test.skipIf(missing.length > 0)(
  "extraction fills empty speech and a later edit wins",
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
        name: `Story 2.22 ${suffix}`,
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
        script_text: "Ada says leave it.",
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
          characterWrite("Ada", { speech_note: "Short sentences.", speech_sample: "I said leave it." }),
          characterWrite("Bea"),
        ],
        added_facts: [],
      });
      expect(applied.error).toBeNull();

      const assets = await member
        .from("assets")
        .select("id, name, kind, speech_note, speech_sample, voice_ref, facts")
        .eq("project_id", projectId)
        .eq("kind", "character")
        .is("deleted_at", null);
      expect(assets.error).toBeNull();
      const characters = (assets.data ?? []) as SpeechRow[];
      const ada = characters.find((row) => row.name === "Ada");
      const bea = characters.find((row) => row.name === "Bea");
      expect(ada?.speech_note).toBe("Short sentences.");
      expect(ada?.speech_sample).toBe("I said leave it.");
      expect(ada?.voice_ref).toBeNull();
      expect(ada?.facts.speech_note).toBeUndefined();
      expect(bea?.speech_note).toBe("");
      expect(bea?.speech_sample).toBe("");
      if (!ada || !bea) return;

      const edited = await member.rpc("save_character_speech", {
        episode_id: episodeId,
        asset_id: ada.id,
        speech_note: "Formal and slow.",
        speech_sample: "Please sit down.",
      });
      expect(edited.error).toBeNull();
      expect(edited.data).toBe(ada.id);

      const refused = await other.rpc("save_character_speech", {
        episode_id: episodeId,
        asset_id: ada.id,
        speech_note: "Stolen.",
        speech_sample: "No.",
      });
      expect(refused.data).toBeNull();
      expect(refused.error?.message ?? "").toContain("episode_not_found");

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
            assetId: ada.id,
            kind: "character",
            name: "Ada",
            facts: {
              role: "protagonist",
              appearance,
              styling: "A grey coat.",
              speech_note: "Clipped and loud.",
              speech_sample: "Get out.",
            },
          },
          {
            action: "update",
            assetId: bea.id,
            kind: "character",
            name: "Bea",
            facts: {
              role: "protagonist",
              appearance,
              styling: "A grey coat.",
              speech_note: "Quiet questions.",
              speech_sample: "Are you staying?",
            },
          },
        ],
        added_facts: [],
      });
      expect(reapplied.error).toBeNull();

      const after = await member
        .from("assets")
        .select("id, name, speech_note, speech_sample, voice_ref")
        .in("id", [ada.id, bea.id]);
      expect(after.error).toBeNull();
      const kept = (after.data ?? []) as SpeechRow[];
      const keptAda = kept.find((row) => row.id === ada.id);
      const keptBea = kept.find((row) => row.id === bea.id);
      expect(keptAda?.speech_note).toBe("Formal and slow.");
      expect(keptAda?.speech_sample).toBe("Please sit down.");
      expect(keptAda?.voice_ref).toBeNull();
      expect(keptBea?.speech_note).toBe("Quiet questions.");
      expect(keptBea?.speech_sample).toBe("Are you staying?");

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
        writes: [sceneWrite("INT. Ada's room")],
        added_facts: [],
      });
      expect(scenes.error).toBeNull();
      const scene = await member
        .from("assets")
        .select("speech_note, speech_sample, voice_ref")
        .eq("project_id", projectId)
        .eq("kind", "scene")
        .maybeSingle();
      expect(scene.error).toBeNull();
      expect(scene.data).toMatchObject({ speech_note: "", speech_sample: "", voice_ref: null });

      expect(await countJobs(member, episodeId, "voice")).toBe(0);
      expect(await countJobs(member, episodeId, "sheet")).toBe(0);
      expect(await countJobs(member, episodeId, "still")).toBe(0);
    } finally {
      if (styleId) {
        await owner.rpc("retire_visual_style", { style_id: styleId });
      }
    }
  },
  60_000,
);
