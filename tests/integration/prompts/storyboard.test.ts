import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";
import { buildShotPrompt } from "../../../src/lib/prompts/build";
import { parseStoryboard, type StoryboardSegment } from "../../../src/lib/shots/storyboard";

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

const script = "Lin Xiaoyu (V.O.): We leave tonight.";
const sceneName = "Office \u00B7 Dusk";
const firstPicture = "Lin Xiaoyu stands by the door.";
const secondPicture = "The letter is on the table.";
const thirdPicture = "The other side of the door.";
const fourthPicture = "The door stays shut.";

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
  console.log(`storyboard test skipped; missing env: ${missing.join(", ")}`);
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

function modelText(): string {
  return [
    "Segment: 1",
    `Scene: ${sceneName}`,
    "Characters: Lin Xiaoyu, Ghost",
    "Props: Letter",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 12",
    "Atmosphere: The room is still.",
    "Sub-shot: 1",
    `Picture: ${firstPicture}`,
    "Sub-shot: 2",
    `Picture: ${secondPicture}`,
    'Line: Lin Xiaoyu says: "We leave tonight."',
    'Line: Lin Xiaoyu says: "We leave tomorrow."',
    'Line: Lin Xiaoyu says: "We leave tonight." Ada hears it.',
    "Cut: reverse",
    "Sub-shot: 3",
    `Picture: ${thirdPicture}`,
    "Sub-shot: 4",
    `Picture: ${fourthPicture}`,
    "Segment: 2",
    `Scene: ${sceneName}`,
    "Characters: Lin Xiaoyu",
    "Props: Letter",
    "Shot type: medium",
    "Camera angle: eye level",
    "Camera movement: hold",
    "Duration: 4",
    "Atmosphere: Gone.",
    "Sub-shot: 1",
    "Picture: One.",
    "Sub-shot: 2",
    "Picture: Two.",
  ].join("\n");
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
    writes: [
      {
        action: "insert",
        assetId: null,
        kind: extractKind,
        name: write.name,
        facts: write.facts,
      },
    ],
    added_facts: [],
  });
  expect(applied.error).toBeNull();
}

async function plantStoryboard(client: SupabaseClient, episodeId: string): Promise<string> {
  const planted = await client.rpc("insert_storyboard_job", {
    episode_id: episodeId,
    status: "recoverable",
    amount_usd: null,
    credit_charge: 1.5,
    output_path: null,
  });
  expect(planted.error).toBeNull();
  expect(typeof planted.data).toBe("string");
  return planted.data as string;
}

type ShotRow = {
  id: string;
  number: number;
  scene_asset_id: string | null;
  duration_ms: number;
  camera_side: string | null;
  sound_cue: string | null;
  status: string;
  prompt_override: string | null;
  description: string;
};

function meetingRanges(prompt: string): void {
  const lines = prompt.split("\n");
  let cursor = 0;
  for (const line of lines) {
    const match = /^(\d+)-(\d+)\s/.exec(line);
    expect(match).not.toBeNull();
    expect(Number(match?.[1])).toBe(cursor);
    cursor = Number(match?.[2]);
  }
  expect(cursor).toBe(12);
}

test.skipIf(missing.length > 0)(
  "a planted storyboard splits one reverse into two shots and then replaces them",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const other = await signIn(env.STORY_ORG_OTHER_EMAIL, env.STORY_ORG_OTHER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);

    await ensureOrganization(owner, "Owner organization");
    await ensureOrganization(other, "Other organization");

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
        name: `Story 2.12 ${suffix}`,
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
    const first = (episodeRead.data ?? [])[0] as { id: string } | undefined;
    expect(first).toBeTruthy();
    if (!first) return;

    const saved = await member.rpc("save_episode_script", {
      episode_id: first.id,
      script_text: script,
    });
    expect(saved.error).toBeNull();

    const jobsBefore = await countExact(member, "jobs", { episode_id: first.id });
    const unlocked = await member.rpc("enqueue_storyboard", { episode_id: first.id });
    expect(unlocked.data).toBeNull();
    expect(unlocked.error?.message ?? "").toContain("script_unlocked");
    expect(await countExact(member, "jobs", { episode_id: first.id })).toBe(jobsBefore);

    const locked = await member.rpc("lock_episode_script", {
      episode_id: first.id,
      confirm_repeat: false,
    });
    expect(locked.error).toBeNull();

    await plantExtract(member, first.id, "character", {
      name: "Lin Xiaoyu",
      facts: {
        role: "protagonist",
        appearance: "A narrow face.",
        styling: "A grey coat.",
      },
    });
    await plantExtract(member, first.id, "scene", {
      name: sceneName,
      facts: {
        location: "Office",
        time: "Dusk",
        description: "A quiet office.",
        lighting: "Warm lamps.",
        place: "Lagos",
        light: "warm dusk",
        ground: "office tile",
        movement: "people walk",
        distinguish: "this city stays itself",
      },
    });
    await plantExtract(member, first.id, "prop", {
      name: "Letter",
      facts: {
        type: "paper",
        description: "A folded letter.",
        rank: "1",
      },
    });

    const assets = await member
      .from("assets")
      .select("id, kind, name")
      .eq("project_id", projectId)
      .is("deleted_at", null);
    expect(assets.error).toBeNull();
    const rows = (assets.data ?? []) as Array<{ id: string; kind: string; name: string }>;
    const character = rows.find((row) => row.kind === "character" && row.name === "Lin Xiaoyu");
    const scene = rows.find((row) => row.kind === "scene" && row.name === sceneName);
    const prop = rows.find((row) => row.kind === "prop" && row.name === "Letter");
    expect(character?.id).toBeTruthy();
    expect(scene?.id).toBeTruthy();
    expect(prop?.id).toBeTruthy();
    if (!character || !scene || !prop) return;

    const segments = parseStoryboard(
      modelText(),
      script,
      [{ id: character.id, name: character.name }],
      [{ id: scene.id, name: scene.name }],
      [{ id: prop.id, name: prop.name }],
    );
    expect(segments).toHaveLength(2);
    expect(segments[0].lines).toEqual([
      { speakerAssetId: character.id, text: "We leave tonight.", delivery: "vo" },
    ]);
    expect(segments[1].lines).toEqual([]);

    const firstJob = await plantStoryboard(member, first.id);
    const applied = await member.rpc("apply_storyboard_result", {
      job_id: firstJob,
      status: "succeeded",
      amount_usd: 0.25,
      provider_billed: true,
      failure_code: null,
      failure_reason: null,
      void_debit: false,
      segments,
    });
    expect(applied.error).toBeNull();
    expect(applied.data).toBe(firstJob);

    const shots = await member
      .from("shots")
      .select(
        "id, number, scene_asset_id, duration_ms, camera_side, sound_cue, status, prompt_override, description",
      )
      .eq("episode_id", first.id)
      .order("number", { ascending: true });
    expect(shots.error).toBeNull();
    const shotRows = (shots.data ?? []) as ShotRow[];
    expect(shotRows).toHaveLength(2);
    expect(shotRows.map((row) => row.number)).toEqual([1, 2]);
    for (const row of shotRows) {
      expect(row.scene_asset_id).toBe(scene.id);
      expect(row.duration_ms).toBe(12000);
      expect(row.camera_side).toBeNull();
      expect(row.sound_cue).toBeNull();
      expect(row.status).toBe("draft");
      expect(row.prompt_override).toBeNull();
    }
    expect(shotRows[0].description).toContain(firstPicture);
    expect(shotRows[0].description).not.toContain(thirdPicture);
    expect(shotRows[1].description).toContain(fourthPicture);

    const performers = await member
      .from("shot_performers")
      .select("shot_id, asset_id, screen_direction, look_target")
      .in(
        "shot_id",
        shotRows.map((row) => row.id),
      );
    expect(performers.error).toBeNull();
    const performerRows = (performers.data ?? []) as Array<{
      shot_id: string;
      asset_id: string;
      screen_direction: string | null;
      look_target: string | null;
    }>;
    expect(performerRows).toHaveLength(2);
    for (const row of performerRows) {
      expect(row.asset_id).toBe(character.id);
      expect(row.screen_direction).toBeNull();
      expect(row.look_target).toBeNull();
    }

    const props = await member
      .from("shot_props")
      .select("shot_id, asset_id")
      .in(
        "shot_id",
        shotRows.map((row) => row.id),
      );
    expect(props.error).toBeNull();
    const propRows = (props.data ?? []) as Array<{ shot_id: string; asset_id: string }>;
    expect(propRows).toHaveLength(2);
    for (const row of propRows) expect(row.asset_id).toBe(prop.id);

    const lines = await member
      .from("spoken_lines")
      .select("shot_id, speaker_asset_id, text, delivery")
      .in(
        "shot_id",
        shotRows.map((row) => row.id),
      );
    expect(lines.error).toBeNull();
    expect(lines.data).toEqual([
      {
        shot_id: shotRows[0].id,
        speaker_asset_id: character.id,
        text: "We leave tonight.",
        delivery: "vo",
      },
    ]);

    const derived = buildShotPrompt(
      shotRows[0].description,
      shotRows[0].duration_ms,
      [character.name],
      scene.name,
      [prop.name],
    );
    expect(derived).not.toContain("We leave tonight.");
    expect(derived).not.toContain("V.O.");
    expect(derived.startsWith(`0-3 @Lin Xiaoyu @${sceneName} @Letter.`)).toBe(true);
    meetingRanges(derived);

    const stages = await member.from("jobs").select("stage").eq("episode_id", first.id);
    expect(stages.error).toBeNull();
    const stageNames = ((stages.data ?? []) as Array<{ stage: string }>).map((row) => row.stage);
    for (const forbidden of ["sheet", "still", "motion", "video"]) {
      expect(stageNames).not.toContain(forbidden);
    }

    const secondJob = await plantStoryboard(member, first.id);
    const replaced = await member.rpc("apply_storyboard_result", {
      job_id: secondJob,
      status: "succeeded",
      amount_usd: 0.25,
      provider_billed: true,
      failure_code: null,
      failure_reason: null,
      void_debit: false,
      segments: [segments[1]] satisfies StoryboardSegment[],
    });
    expect(replaced.error).toBeNull();

    const afterReplace = await member
      .from("shots")
      .select("id")
      .eq("episode_id", first.id);
    expect(afterReplace.error).toBeNull();
    const remaining = (afterReplace.data ?? []) as Array<{ id: string }>;
    expect(remaining).toHaveLength(1);
    const spoken = await member
      .from("spoken_lines")
      .select("id")
      .eq("shot_id", remaining[0].id);
    expect(spoken.error).toBeNull();
    expect(spoken.data ?? []).toEqual([]);

    const thirdJob = await plantStoryboard(member, first.id);
    const blank = await member.rpc("apply_storyboard_result", {
      job_id: thirdJob,
      status: "succeeded",
      amount_usd: 0.25,
      provider_billed: true,
      failure_code: null,
      failure_reason: null,
      void_debit: false,
      segments: [],
    });
    expect(blank.data).toBeNull();
    expect(blank.error?.message ?? "").toContain("blank_storyboard");

    const afterBlank = await member.from("shots").select("id").eq("episode_id", first.id);
    expect(afterBlank.error).toBeNull();
    expect(afterBlank.data).toEqual([{ id: remaining[0].id }]);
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
  90_000,
);
