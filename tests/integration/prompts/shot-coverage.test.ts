import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import { parseStoryboard } from "../../../src/lib/shots/storyboard";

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

const script = "We leave tonight. The gate is shut.";
const marketName = "Market \u00B7 Day";
const gateName = "Gate \u00B7 Day";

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
  console.log(`shot coverage test skipped; missing env: ${missing.join(", ")}`);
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

async function plantExtract(
  client: SupabaseClient,
  episodeId: string,
  extractKind: "character" | "scene" | "prop",
  write: { name: string; facts: Record<string, string> },
): Promise<void> {
  const planted = await client.rpc("insert_job", {
    episode_id: episodeId,
    stage: "extract",
    status: "recoverable",
    amount_usd: null,
    credit_charge: 1.5,
    output_path: null,
    extract_kind: extractKind,
  });
  expect(planted.error).toBeNull();
  const applied = await client.rpc("apply_extract_result", {
    job_id: planted.data,
    status: "succeeded",
    amount_usd: 0.25,
    provider_billed: true,
    failure_code: null,
    failure_reason: null,
    void_debit: false,
    writes: [{ action: "insert", assetId: null, kind: extractKind, name: write.name, facts: write.facts }],
    added_facts: [],
  });
  expect(applied.error).toBeNull();
}

function sceneFacts(location: string, place: string): Record<string, string> {
  return {
    location,
    time: "Day",
    description: "A quiet place.",
    lighting: "Hard sun.",
    place,
    light: "hard sun",
    ground: "packed earth",
    movement: "foot traffic",
    distinguish: "this city stays itself",
  };
}

function modelText(): string {
  return [
    "Segment: 1",
    "Scene: Lagos",
    "Plate: city",
    "Characters: Ada",
    "Props: none",
    "Shot type: wide",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 10",
    "Atmosphere: Quiet.",
    "Sub-shot: 1",
    "Picture: Traffic fills the road.",
    "Sub-shot: 2",
    "Picture: The lights change.",
    "Join: cut",
    "Segment: 2",
    `Scene: ${marketName}`,
    "Plate: scene",
    "Characters: Ada",
    "Props: none",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 12",
    "Atmosphere: Loud.",
    "Sub-shot: 1",
    "Picture: Ada stands in the market.",
    "Sub-shot: 2",
    "Picture: Ada looks down the road.",
    'Line: Ada says: "We leave tonight."',
    "Join: cut",
    "Segment: 3",
    "Scene: Kano",
    "Plate: city",
    "Characters: Ada",
    "Props: none",
    "Shot type: wide",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 10",
    "Atmosphere: Gone.",
    "Sub-shot: 1",
    "Picture: A street in Kano.",
    "Sub-shot: 2",
    "Picture: The street stays empty.",
    "Join: cut",
    "Segment: 4",
    `Scene: ${marketName}`,
    "Plate: scene",
    "Characters: Ada",
    "Props: none",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 8",
    "Atmosphere: Soft.",
    "Sub-shot: 1",
    "Picture: The market fades.",
    "Sub-shot: 2",
    "Picture: The gate appears.",
    "Join: match",
    "Segment: 5",
    `Scene: ${gateName}`,
    "Plate: scene",
    "Characters: Ada",
    "Props: none",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 12",
    "Atmosphere: Still.",
    "Sub-shot: 1",
    "Picture: Ada stands at the gate.",
    "Sub-shot: 2",
    "Picture: The gate stays shut.",
    'Line: Ada says: "The gate is shut."',
    "Join: cut",
    "Segment: 6",
    `Scene: ${marketName}`,
    "Plate: prop",
    "Characters: Ada",
    "Props: Letter",
    "Shot type: close",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 10",
    "Atmosphere: Near.",
    "Sub-shot: 1",
    "Picture: The letter fills the frame.",
    "Sub-shot: 2",
    "Picture: The fold stays sharp.",
    "Join: cut",
  ].join("\n");
}

type ShotRow = {
  id: string;
  number: number;
  scene_asset_id: string | null;
  coverage: string;
  from_shot_id: string | null;
  to_shot_id: string | null;
  duration_ms: number;
  camera_side: string | null;
  status: string;
  description: string;
};

test.skipIf(missing.length > 0)(
  "a silent traffic plate is b-roll, a spoken line is dialogue, and a match cut adds no place",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);
    await ensureOrganization(owner, "Owner organization");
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
        name: `Story 2.17 ${suffix}`,
        aspect_ratio: "16:9",
        visual_style_id: styleId,
      });
      expect(created.error).toBeNull();
      const projectId = created.data as string;

      const seasonRead = await member.from("seasons").select("id").eq("project_id", projectId);
      expect(seasonRead.error).toBeNull();
      const seasonId = (seasonRead.data?.[0] as { id: string } | undefined)?.id;
      expect(seasonId).toBeTruthy();
      const episodeRead = await member.from("episodes").select("id").eq("season_id", seasonId).order("position", { ascending: true });
      expect(episodeRead.error).toBeNull();
      const episodeId = (episodeRead.data?.[0] as { id: string } | undefined)?.id;
      expect(episodeId).toBeTruthy();
      if (!episodeId) return;

      const saved = await member.rpc("save_episode_script", { episode_id: episodeId, script_text: script });
      expect(saved.error).toBeNull();
      const locked = await member.rpc("lock_episode_script", { episode_id: episodeId, confirm_repeat: false });
      expect(locked.error).toBeNull();

      await plantExtract(member, episodeId, "character", {
        name: "Ada",
        facts: { role: "protagonist", appearance: "A narrow face.", styling: "A grey coat." },
      });
      await plantExtract(member, episodeId, "scene", { name: marketName, facts: sceneFacts("Market", "Lagos") });
      await plantExtract(member, episodeId, "scene", { name: gateName, facts: sceneFacts("Gate", "Abuja") });
      await plantExtract(member, episodeId, "prop", {
        name: "Letter",
        facts: { type: "paper", description: "A folded letter.", rank: "1" },
      });

      const placesBefore = await member.from("places").select("id, name").eq("project_id", projectId);
      expect(placesBefore.error).toBeNull();
      const placeRows = (placesBefore.data ?? []) as Array<{ id: string; name: string }>;
      expect(placeRows.map((row) => row.name).sort()).toEqual(["Abuja", "Lagos"]);
      const lagos = placeRows.find((row) => row.name === "Lagos");
      expect(lagos?.id).toBeTruthy();

      const scenesBefore = await member
        .from("assets")
        .select("id, name, place_id")
        .eq("project_id", projectId)
        .eq("kind", "scene")
        .is("deleted_at", null);
      expect(scenesBefore.error).toBeNull();
      const sceneRows = (scenesBefore.data ?? []) as Array<{ id: string; name: string; place_id: string | null }>;
      expect(sceneRows).toHaveLength(2);

      const assets = await member.from("assets").select("id, kind, name").eq("project_id", projectId).is("deleted_at", null);
      expect(assets.error).toBeNull();
      const assetRows = (assets.data ?? []) as Array<{ id: string; kind: string; name: string }>;
      const character = assetRows.find((row) => row.kind === "character" && row.name === "Ada");
      const prop = assetRows.find((row) => row.kind === "prop" && row.name === "Letter");
      expect(character?.id).toBeTruthy();
      expect(prop?.id).toBeTruthy();
      if (!character || !prop) return;

      const segments = parseStoryboard(
        modelText(),
        script,
        [{ id: character.id, name: character.name }],
        sceneRows.map((row) => ({
          id: row.id,
          name: row.name,
          placeName: placeRows.find((place) => place.id === row.place_id)?.name ?? null,
        })),
        [{ id: prop.id, name: prop.name }],
      );
      expect(segments.map((segment) => segment.coverage)).toEqual([
        "broll",
        "dialogue",
        "transition",
        "dialogue",
        "broll",
      ]);
      expect(segments.some((segment) => segment.coverage === "bridge")).toBe(false);
      expect(JSON.stringify(segments)).not.toContain("Kano");

      const planted = await member.rpc("insert_storyboard_job", {
        episode_id: episodeId,
        status: "recoverable",
        amount_usd: null,
        credit_charge: 1.5,
        output_path: null,
      });
      expect(planted.error).toBeNull();
      const applied = await member.rpc("apply_storyboard_result", {
        job_id: planted.data,
        status: "succeeded",
        amount_usd: 0.25,
        provider_billed: true,
        failure_code: null,
        failure_reason: null,
        void_debit: false,
        segments,
      });
      expect(applied.error).toBeNull();

      const placesAfter = await member.from("places").select("id").eq("project_id", projectId);
      expect(placesAfter.error).toBeNull();
      expect(placesAfter.data ?? []).toHaveLength(placeRows.length);

      const scenesAfter = await member
        .from("assets")
        .select("id, name, facts, place_id, site_id, side")
        .eq("project_id", projectId)
        .eq("kind", "scene")
        .is("deleted_at", null);
      expect(scenesAfter.error).toBeNull();
      const storedScenes = (scenesAfter.data ?? []) as Array<{
        id: string;
        name: string;
        facts: { location?: string; time?: string; description?: string };
        place_id: string | null;
        site_id: string | null;
        side: string | null;
      }>;
      expect(storedScenes).toHaveLength(3);
      const plate = storedScenes.find((row) => row.facts.location === "Lagos plate");
      expect(plate).toBeTruthy();
      if (!plate || !lagos) return;
      expect(plate.name).toBe("Lagos plate \u00B7 day");
      expect(plate.facts.time?.toLowerCase()).toBe("day");
      expect(plate.side).toBe("exterior");
      expect(plate.site_id).toBeNull();
      expect(plate.place_id).toBe(lagos.id);
      expect(plate.facts.description ?? "").not.toMatch(/\b(person|people|man|woman|child|crowd|room)\b/i);

      const shots = await member
        .from("shots")
        .select("id, number, scene_asset_id, coverage, from_shot_id, to_shot_id, duration_ms, camera_side, status, description")
        .eq("episode_id", episodeId)
        .order("number", { ascending: true });
      expect(shots.error).toBeNull();
      const shotRows = (shots.data ?? []) as ShotRow[];
      expect(shotRows.map((row) => row.coverage)).toEqual(["broll", "dialogue", "transition", "dialogue", "broll"]);
      expect(shotRows.some((row) => row.coverage === "bridge")).toBe(false);
      expect(shotRows[0].scene_asset_id).toBe(plate.id);
      expect(shotRows[0].description).toContain("Traffic fills the road.");
      expect(shotRows[0].camera_side).toBeNull();
      expect(shotRows[0].status).toBe("draft");
      expect(shotRows[2].from_shot_id).toBe(shotRows[1].id);
      expect(shotRows[2].to_shot_id).toBe(shotRows[3].id);
      expect(shotRows[2].scene_asset_id).not.toBe(plate.id);
      const market = sceneRows.find((row) => row.name === marketName);
      expect(shotRows[4].scene_asset_id).toBe(market?.id);

      const lines = await member.from("spoken_lines").select("shot_id, text").in(
        "shot_id",
        shotRows.map((row) => row.id),
      );
      expect(lines.error).toBeNull();
      const lineRows = (lines.data ?? []) as Array<{ shot_id: string; text: string }>;
      expect(lineRows.find((row) => row.shot_id === shotRows[1].id)?.text).toBe("We leave tonight.");
      expect(lineRows.find((row) => row.shot_id === shotRows[3].id)?.text).toBe("The gate is shut.");
      expect(lineRows.some((row) => row.shot_id === shotRows[0].id)).toBe(false);

      const props = await member.from("shot_props").select("shot_id, asset_id").eq("shot_id", shotRows[4].id);
      expect(props.error).toBeNull();
      expect(props.data).toEqual([{ shot_id: shotRows[4].id, asset_id: prop.id }]);

      const stages = await member.from("jobs").select("stage").eq("episode_id", episodeId);
      expect(stages.error).toBeNull();
      const stageNames = ((stages.data ?? []) as Array<{ stage: string }>).map((row) => row.stage);
      for (const forbidden of ["sheet", "still", "motion", "video"]) {
        expect(stageNames).not.toContain(forbidden);
      }

      const again = await member.rpc("insert_storyboard_job", {
        episode_id: episodeId,
        status: "recoverable",
        amount_usd: null,
        credit_charge: 1.5,
        output_path: null,
      });
      expect(again.error).toBeNull();
      const reapplied = await member.rpc("apply_storyboard_result", {
        job_id: again.data,
        status: "succeeded",
        amount_usd: 0.25,
        provider_billed: true,
        failure_code: null,
        failure_reason: null,
        void_debit: false,
        segments,
      });
      expect(reapplied.error).toBeNull();
      const scenesReused = await member
        .from("assets")
        .select("id")
        .eq("project_id", projectId)
        .eq("kind", "scene")
        .is("deleted_at", null);
      expect(scenesReused.error).toBeNull();
      expect(scenesReused.data ?? []).toHaveLength(3);
      const placesReused = await member.from("places").select("id").eq("project_id", projectId);
      expect(placesReused.error).toBeNull();
      expect(placesReused.data ?? []).toHaveLength(2);

      const beforeBridge = await member
        .from("shots")
        .select("id, number, coverage")
        .eq("episode_id", episodeId)
        .order("number", { ascending: true });
      expect(beforeBridge.error).toBeNull();
      const beforeRows = (beforeBridge.data ?? []) as Array<{ id: string; number: number; coverage: string }>;
      expect(beforeRows.some((row) => row.coverage === "bridge")).toBe(false);
      const match = beforeRows.find((row) => row.coverage === "transition");
      expect(match).toBeTruthy();
      if (!match) return;

      const inserted = await member.rpc("insert_bridge", {
        p_episode_id: episodeId,
        p_after_shot_id: match.id,
      });
      expect(inserted.error).toBeNull();
      expect(typeof inserted.data).toBe("string");

      const afterBridge = await member
        .from("shots")
        .select("id, number, coverage, duration_ms, scene_asset_id, camera_side, status")
        .eq("episode_id", episodeId)
        .order("number", { ascending: true });
      expect(afterBridge.error).toBeNull();
      const bridged = (afterBridge.data ?? []) as Array<{
        id: string;
        number: number;
        coverage: string;
        duration_ms: number;
        scene_asset_id: string | null;
        camera_side: string | null;
        status: string;
      }>;
      expect(bridged).toHaveLength(beforeRows.length + 1);
      const bridge = bridged.find((row) => row.id === inserted.data);
      expect(bridge?.coverage).toBe("bridge");
      expect(bridge?.number).toBe(match.number + 1);
      expect(bridge?.duration_ms).toBeGreaterThanOrEqual(8000);
      expect(bridge?.duration_ms).toBeLessThanOrEqual(10000);
      expect(bridge?.camera_side).toBeNull();
      expect(bridge?.status).toBe("draft");
      expect(bridged.map((row) => row.number)).toEqual(bridged.map((_, index) => index + 1));

      const bridgeLines = await member.from("spoken_lines").select("id").eq("shot_id", inserted.data as string);
      expect(bridgeLines.error).toBeNull();
      expect(bridgeLines.data ?? []).toEqual([]);

      const bridgeScene = await member
        .from("assets")
        .select("id, name, facts, place_id, site_id, side")
        .eq("id", bridge?.scene_asset_id ?? "")
        .maybeSingle();
      expect(bridgeScene.error).toBeNull();
      const scene = bridgeScene.data as {
        id: string;
        facts: { location?: string };
        place_id: string | null;
        site_id: string | null;
        side: string | null;
      } | null;
      expect(scene?.facts.location).toBe("Lagos to Abuja");
      expect(scene?.place_id).toBeNull();
      expect(scene?.site_id).toBeNull();
      expect(scene?.side).toBe("exterior");

      const placesWithBridge = await member.from("places").select("id").eq("project_id", projectId);
      expect(placesWithBridge.error).toBeNull();
      expect(placesWithBridge.data ?? []).toHaveLength(2);

      const removed = await member.rpc("delete_bridge", { p_shot_id: inserted.data });
      expect(removed.error).toBeNull();
      const afterDelete = await member.from("shots").select("id, number, coverage").eq("episode_id", episodeId).order("number", { ascending: true });
      expect(afterDelete.error).toBeNull();
      const remaining = (afterDelete.data ?? []) as Array<{ id: string; number: number; coverage: string }>;
      expect(remaining.some((row) => row.coverage === "bridge")).toBe(false);
      expect(remaining).toHaveLength(beforeRows.length);
      expect(remaining.map((row) => row.number)).toEqual(remaining.map((_, index) => index + 1));

      const sceneStillThere = await member.from("assets").select("id").eq("id", scene?.id ?? "").maybeSingle();
      expect(sceneStillThere.error).toBeNull();
      expect(sceneStillThere.data).toEqual({ id: scene?.id });
      const placesAfterDelete = await member.from("places").select("id").eq("project_id", projectId);
      expect(placesAfterDelete.error).toBeNull();
      expect(placesAfterDelete.data ?? []).toHaveLength(2);

      const reused = await member.rpc("insert_bridge", {
        p_episode_id: episodeId,
        p_after_shot_id: match.id,
      });
      expect(reused.error).toBeNull();
      const reusedShot = await member.from("shots").select("scene_asset_id").eq("id", reused.data as string).maybeSingle();
      expect(reusedShot.error).toBeNull();
      expect((reusedShot.data as { scene_asset_id: string } | null)?.scene_asset_id).toBe(scene?.id);
    } finally {
      if (styleId !== "") {
        const retired = await owner.rpc("retire_visual_style", { style_id: styleId });
        if (retired.error) throw new Error(retired.error.message);
      }
    }
  },
  120_000,
);
