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
  console.log(`scene site test skipped; missing env: ${missing.join(", ")}`);
}

async function signIn(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(error?.message ?? "Sign-in failed");
  return client;
}

function sceneWrite(input: {
  name: string;
  location: string;
  time: string;
  place: string;
  ground: string;
  site: string;
  materials: string;
  side: string;
}) {
  return {
    action: "insert",
    assetId: null,
    kind: "scene",
    name: input.name,
    facts: {
      location: input.location,
      time: input.time,
      description: "An empty space.",
      lighting: "Noon",
      place: input.place,
      light: "hard noon",
      ground: input.ground,
      movement: "people walk",
      distinguish: "this city stays itself",
      site: input.site,
      kind: "home",
      materials: input.materials,
      condition: "kept",
      side: input.side,
    },
  };
}

test.skipIf(missing.length > 0)(
  "two homes in one city stay two sites, and a scene can move without a prompt job",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);
    const suffix = crypto.randomUUID();
    const styleName = `Ink wash ${suffix}`;
    const fragment = `flat ink wash, no text, ${suffix}`;
    let styleId = "";
    const maryMaterials = "teak panels and white walls";
    const adaMaterials = "blue tiles and a steel rail";

    try {
      const addedStyle = await owner.rpc("add_visual_style", {
        name: styleName,
        prompt_fragment: fragment,
      });
      expect(addedStyle.error).toBeNull();
      styleId = addedStyle.data as string;

      const created = await member.rpc("create_project", {
        name: `Story 2.16 ${suffix}`,
        aspect_ratio: "16:9",
        visual_style_id: styleId,
      });
      expect(created.error).toBeNull();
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
      if (!episodeId) return;

      const saved = await member.rpc("save_episode_script", {
        episode_id: episodeId,
        script_text: "Mary cooks in the parlor. Ada waits at the gate.",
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

      const applied = await member.rpc("apply_extract_result", {
        job_id: sceneJob.data,
        status: "succeeded",
        amount_usd: 0.25,
        provider_billed: true,
        failure_code: null,
        failure_reason: null,
        void_debit: false,
        writes: [
          sceneWrite({
            name: "INT. Mary's parlor · Day",
            location: "INT. Mary's parlor",
            time: "Day",
            place: "Lagos",
            ground: "red Lagos dust",
            site: "Mary's home",
            materials: maryMaterials,
            side: "interior",
          }),
          sceneWrite({
            name: "EXT. Mary's gate · Day",
            location: "EXT. Mary's gate",
            time: "Day",
            place: "Lagos",
            ground: "red Lagos dust",
            site: "mary's home",
            materials: maryMaterials,
            side: "exterior",
          }),
          sceneWrite({
            name: "INT. Ada's flat · Day",
            location: "INT. Ada's flat",
            time: "Day",
            place: "Lagos",
            ground: "red Lagos dust",
            site: "Ada's flat",
            materials: adaMaterials,
            side: "interior",
          }),
          sceneWrite({
            name: "EXT. Ada's street · Day",
            location: "EXT. Ada's street",
            time: "Day",
            place: "Lagos",
            ground: "red Lagos dust",
            site: "Ada's flat",
            materials: adaMaterials,
            side: "exterior",
          }),
          sceneWrite({
            name: "INT. Mary's parlor · Night",
            location: "INT. Mary's parlor",
            time: "Night",
            place: "Lagos",
            ground: "red Lagos dust",
            site: "Mary's home",
            materials: "paint that must not replace",
            side: "interior",
          }),
          sceneWrite({
            name: "EXT. Chidi's gate · Day",
            location: "EXT. Chidi's gate",
            time: "Day",
            place: "Abuja",
            ground: "wide Abuja asphalt",
            site: "Chidi's house",
            materials: "concrete lintel",
            side: "exterior",
          }),
        ],
        added_facts: [],
      });
      expect(applied.error).toBeNull();

      const places = await member.from("places").select("id, name").eq("project_id", projectId);
      expect(places.error).toBeNull();
      const placeRows = (places.data ?? []) as Array<{ id: string; name: string }>;
      const lagos = placeRows.find((row) => row.name === "Lagos");
      const abuja = placeRows.find((row) => row.name === "Abuja");
      expect(lagos?.id).toBeTruthy();
      expect(abuja?.id).toBeTruthy();

      const sites = await member
        .from("sites")
        .select("id, place_id, name, materials, condition")
        .eq("project_id", projectId);
      expect(sites.error).toBeNull();
      const siteRows = (sites.data ?? []) as Array<{
        id: string;
        place_id: string;
        name: string;
        materials: string;
        condition: string;
      }>;
      const lagosSites = siteRows.filter((row) => row.place_id === lagos?.id);
      expect(lagosSites.map((row) => row.name).sort()).toEqual(["Ada's flat", "Mary's home"]);
      const mary = lagosSites.find((row) => row.name === "Mary's home");
      const ada = lagosSites.find((row) => row.name === "Ada's flat");
      const chidi = siteRows.find((row) => row.name === "Chidi's house");
      expect(mary?.materials).toBe(maryMaterials);
      expect(ada?.materials).toBe(adaMaterials);
      expect(mary?.materials).not.toBe(ada?.materials);
      expect(chidi?.place_id).toBe(abuja?.id);

      const scenes = await member
        .from("assets")
        .select("id, name, place_id, site_id, side")
        .eq("project_id", projectId)
        .eq("kind", "scene")
        .is("deleted_at", null);
      expect(scenes.error).toBeNull();
      const sceneRows = (scenes.data ?? []) as Array<{
        id: string;
        name: string;
        place_id: string | null;
        site_id: string | null;
        side: string | null;
      }>;
      const dayNames = [
        "INT. Mary's parlor · Day",
        "EXT. Mary's gate · Day",
        "INT. Ada's flat · Day",
        "EXT. Ada's street · Day",
      ];
      const dayScenes = dayNames.map((name) => sceneRows.find((row) => row.name === name));
      expect(dayScenes.every((row) => row?.place_id === lagos?.id)).toBe(true);
      expect(new Set(dayScenes.map((row) => row?.site_id)).size).toBe(2);
      const maryDay = sceneRows.find((row) => row.name === "INT. Mary's parlor · Day");
      const maryNight = sceneRows.find((row) => row.name === "INT. Mary's parlor · Night");
      const maryGate = sceneRows.find((row) => row.name === "EXT. Mary's gate · Day");
      const adaStreet = sceneRows.find((row) => row.name === "EXT. Ada's street · Day");
      expect(maryDay?.site_id).toBe(mary?.id);
      expect(maryGate?.site_id).toBe(mary?.id);
      expect(maryNight?.site_id).toBe(mary?.id);
      expect(maryNight?.side).toBe("interior");
      expect(maryGate?.side).toBe("exterior");
      expect(adaStreet?.site_id).toBe(ada?.id);
      expect(dayScenes.map((row) => row?.place_id)).toEqual([lagos?.id, lagos?.id, lagos?.id, lagos?.id]);

      const interiorPassage = "A carved chair sits beside the table.";
      const exteriorPassage = "The red gate faces the lane.";

      async function storePrompt(assetId: string | undefined, passage: string) {
        const job = await member.rpc("insert_job", {
          episode_id: episodeId,
          stage: "prompt",
          status: "recoverable",
          amount_usd: null,
          credit_charge: 1.5,
          output_path: null,
          extract_kind: null,
          asset_id: assetId,
        });
        expect(job.error).toBeNull();
        const stored = await member.rpc("apply_still_prompt_result", {
          job_id: job.data,
          status: "succeeded",
          amount_usd: 0.25,
          provider_billed: true,
          failure_code: null,
          failure_reason: null,
          void_debit: false,
          passage,
        });
        expect(stored.error).toBeNull();
      }

      await storePrompt(maryDay?.id, interiorPassage);
      await storePrompt(maryGate?.id, exteriorPassage);

      const storedPrompts = await member
        .from("assets")
        .select("id, prompt")
        .in("id", [maryDay?.id, maryGate?.id]);
      expect(storedPrompts.error).toBeNull();
      const promptById = new Map(
        ((storedPrompts.data ?? []) as Array<{ id: string; prompt: string }>).map((row) => [row.id, row.prompt]),
      );
      const interiorPrompt = promptById.get(maryDay?.id ?? "") ?? "";
      const exteriorPrompt = promptById.get(maryGate?.id ?? "") ?? "";
      expect(interiorPrompt).toContain(`Materials: ${maryMaterials}`);
      expect(interiorPrompt).not.toContain(adaMaterials);
      expect(interiorPrompt.startsWith(`${fragment}\n\n`)).toBe(true);
      expect(interiorPrompt).toContain("Ground: red Lagos dust");
      expect(exteriorPrompt).toContain("Side: exterior");
      expect(exteriorPrompt).not.toContain(interiorPassage);
      expect(exteriorPrompt).not.toContain(adaMaterials);

      const promptsBefore = await member
        .from("jobs")
        .select("id")
        .eq("episode_id", episodeId)
        .eq("stage", "prompt");
      expect(promptsBefore.error).toBeNull();
      expect(promptsBefore.data ?? []).toHaveLength(2);

      const moved = await member.rpc("save_scene_site", {
        project_id: projectId,
        episode_id: episodeId,
        asset_id: adaStreet?.id,
        site_id: mary?.id,
        side: "interior",
        materials: maryMaterials,
        condition: "freshly kept",
      });
      expect(moved.error).toBeNull();

      const promptsAfter = await member
        .from("jobs")
        .select("id")
        .eq("episode_id", episodeId)
        .eq("stage", "prompt");
      expect(promptsAfter.data ?? []).toHaveLength((promptsBefore.data ?? []).length);

      const movedScene = await member
        .from("assets")
        .select("site_id, side, place_id")
        .eq("id", adaStreet?.id)
        .maybeSingle();
      expect(movedScene.error).toBeNull();
      expect(movedScene.data).toEqual({
        site_id: mary?.id,
        side: "interior",
        place_id: lagos?.id,
      });

      const materialsAfter = await member.from("sites").select("id, materials, condition").eq("project_id", projectId);
      const materialRows = (materialsAfter.data ?? []) as Array<{
        id: string;
        materials: string;
        condition: string;
      }>;
      expect(materialRows.find((row) => row.id === mary?.id)?.condition).toBe("freshly kept");
      expect(materialRows.find((row) => row.id === ada?.id)?.materials).toBe(adaMaterials);

      const refused = await member.rpc("save_scene_site", {
        project_id: projectId,
        episode_id: episodeId,
        asset_id: maryDay?.id,
        site_id: chidi?.id,
        side: "exterior",
        materials: "concrete lintel",
        condition: "worn",
      });
      expect(refused.data).toBeNull();
      expect(refused.error?.message ?? "").toContain("site_not_found");

      const blank = await member.rpc("save_scene_site", {
        project_id: projectId,
        episode_id: episodeId,
        asset_id: maryDay?.id,
        site_id: mary?.id,
        side: "interior",
        materials: "   ",
        condition: "kept",
      });
      expect(blank.data).toBeNull();
      expect(blank.error?.message ?? "").toContain("blank_site");
    } finally {
      if (styleId !== "") {
        const retired = await owner.rpc("retire_visual_style", { style_id: styleId });
        if (retired.error) throw new Error(retired.error.message);
      }
    }
  },
  60_000,
);
