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
  console.log(`scene place test skipped; missing env: ${missing.join(", ")}`);
}

async function signIn(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(error?.message ?? "Sign-in failed");
  return client;
}

function sceneWrite(name: string, place: string, ground: string) {
  return {
    action: "insert",
    assetId: null,
    kind: "scene",
    name,
    facts: {
      location: name,
      time: "Day",
      description: "An empty street.",
      lighting: "Noon",
      place,
      light: place === "unplaced" ? "" : "hard noon",
      ground,
      movement: place === "unplaced" ? "" : "people walk",
      distinguish: place === "unplaced" ? "" : "this city stays itself",
    },
  };
}

test.skipIf(missing.length > 0)(
  "Lagos and Abuja stay two places on one style, and back home stays unplaced",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);
    const suffix = crypto.randomUUID();
    const styleName = `Ink wash ${suffix}`;
    const fragment = `flat ink wash, no text, ${suffix}`;
    let styleId = "";

    try {
      const addedStyle = await owner.rpc("add_visual_style", {
        name: styleName,
        prompt_fragment: fragment,
      });
      expect(addedStyle.error).toBeNull();
      styleId = addedStyle.data as string;

      const created = await member.rpc("create_project", {
        name: `Story 2.15 ${suffix}`,
        aspect_ratio: "16:9",
        visual_style_id: styleId,
      });
      expect(created.error).toBeNull();
      const projectId = created.data as string;

      const before = await member
        .from("projects")
        .select("visual_style_id")
        .eq("id", projectId)
        .maybeSingle();
      expect(before.error).toBeNull();
      const visualStyleId = (before.data as { visual_style_id: string }).visual_style_id;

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
      if (!episodeId) return;

      const saved = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: "Lin Xiaoyu walks into the room and stops.",
      });
      expect(saved.error).toBeNull();
      const locked = await member.rpc("lock_episode_script", {
        episode_id: episodeId,
        confirm_repeat: false,
      });
      expect(locked.error).toBeNull();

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

      const appliedScenes = await member.rpc("apply_extract_result", {
        job_id: sceneJob.data,
        status: "succeeded",
        amount_usd: 0.25,
        provider_billed: true,
        failure_code: null,
        failure_reason: null,
        void_debit: false,
        writes: [
          sceneWrite("Lagos street", "Lagos", "red Lagos dust"),
          sceneWrite("Abuja road", "Abuja", "wide Abuja asphalt"),
          sceneWrite("Lagos market", "lagos", "red Lagos dust"),
          sceneWrite("Home", "unplaced", ""),
        ],
        added_facts: [],
      });
      expect(appliedScenes.error).toBeNull();

      const places = await member
        .from("places")
        .select("id, name, ground")
        .eq("project_id", projectId);
      expect(places.error).toBeNull();
      const placeRows = (places.data ?? []) as Array<{ id: string; name: string; ground: string }>;
      expect(placeRows.map((row) => row.name).sort()).toEqual(["Abuja", "Lagos"]);
      expect(placeRows.some((row) => row.name.toLowerCase() === "unplaced")).toBe(false);

      const scenes = await member
        .from("assets")
        .select("id, name, kind, place_id, prompt")
        .eq("project_id", projectId)
        .eq("kind", "scene")
        .is("deleted_at", null);
      expect(scenes.error).toBeNull();
      const sceneRows = (scenes.data ?? []) as Array<{
        id: string;
        name: string;
        place_id: string | null;
        prompt: string;
      }>;
      const lagos = placeRows.find((row) => row.name === "Lagos");
      const abuja = placeRows.find((row) => row.name === "Abuja");
      expect(sceneRows.find((row) => row.name === "Lagos street")?.place_id).toBe(lagos?.id);
      expect(sceneRows.find((row) => row.name === "Lagos market")?.place_id).toBe(lagos?.id);
      expect(sceneRows.find((row) => row.name === "Abuja road")?.place_id).toBe(abuja?.id);
      expect(sceneRows.find((row) => row.name === "Home")?.place_id).toBeNull();

      const after = await member
        .from("projects")
        .select("visual_style_id")
        .eq("id", projectId)
        .maybeSingle();
      expect((after.data as { visual_style_id: string }).visual_style_id).toBe(visualStyleId);

      const styles = await member.from("visual_styles").select("id").eq("name", "Lagos");
      expect(styles.error).toBeNull();
      expect(styles.data ?? []).toEqual([]);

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
      const appliedCharacter = await member.rpc("apply_extract_result", {
        job_id: characterJob.data,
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
        added_facts: [],
      });
      expect(appliedCharacter.error).toBeNull();

      const character = await member
        .from("assets")
        .select("id")
        .eq("project_id", projectId)
        .eq("kind", "character")
        .maybeSingle();
      expect(character.error).toBeNull();
      const characterId = (character.data as { id: string }).id;
      const abujaAssetId = sceneRows.find((row) => row.name === "Abuja road")?.id;
      expect(abujaAssetId).toBeTruthy();

      const passage = "The scene is empty.";
      const abujaPromptJob = await member.rpc("insert_job", {
        episode_id: episodeId,
        stage: "prompt",
        status: "recoverable",
        amount_usd: null,
        credit_charge: 1.5,
        output_path: null,
        extract_kind: null,
        asset_id: abujaAssetId,
      });
      expect(abujaPromptJob.error).toBeNull();
      const storedAbuja = await member.rpc("apply_still_prompt_result", {
        job_id: abujaPromptJob.data,
        status: "succeeded",
        amount_usd: 0.25,
        provider_billed: true,
        failure_code: null,
        failure_reason: null,
        void_debit: false,
        passage,
      });
      expect(storedAbuja.error).toBeNull();

      const abujaPrompt = await member.from("assets").select("prompt").eq("id", abujaAssetId).maybeSingle();
      const abujaText = (abujaPrompt.data as { prompt: string }).prompt;
      expect(abujaText.startsWith(`${fragment}\n\n`)).toBe(true);
      expect(abujaText).toContain("Ground: wide Abuja asphalt");
      expect(abujaText).not.toContain("red Lagos dust");
      expect(abujaText.endsWith(passage)).toBe(true);

      const characterPromptJob = await member.rpc("insert_job", {
        episode_id: episodeId,
        stage: "prompt",
        status: "recoverable",
        amount_usd: null,
        credit_charge: 1.5,
        output_path: null,
        extract_kind: null,
        asset_id: characterId,
      });
      expect(characterPromptJob.error).toBeNull();
      const storedCharacter = await member.rpc("apply_still_prompt_result", {
        job_id: characterPromptJob.data,
        status: "succeeded",
        amount_usd: 0.25,
        provider_billed: true,
        failure_code: null,
        failure_reason: null,
        void_debit: false,
        passage: "A front-face close-up and three equal-height full-body views.",
      });
      expect(storedCharacter.error).toBeNull();
      const characterPrompt = await member.from("assets").select("prompt").eq("id", characterId).maybeSingle();
      const characterText = (characterPrompt.data as { prompt: string }).prompt;
      expect(characterText).toBe(
        `${fragment}\nA front-face close-up and three equal-height full-body views.`,
      );
      expect(characterText).not.toContain("Ground:");
    } finally {
      if (styleId !== "") {
        const retired = await owner.rpc("retire_visual_style", { style_id: styleId });
        if (retired.error) throw new Error(retired.error.message);
      }
    }
  },
  60_000,
);
