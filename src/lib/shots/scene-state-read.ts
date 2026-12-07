import type { SupabaseClient } from "@supabase/supabase-js";
import type { Fact } from "../domain/fact";
import { mapFactRow } from "../facts/save-fact";
import { sceneNumberPattern } from "../facts/span";
import {
  boundScenePlace,
  isReferenceStateReason,
  referenceSourceStatement,
  referenceSpanBlock,
  sceneNumberForShot,
  shotFactLines,
} from "./scene-state";

export type ShotSceneState = {
  sceneNumber: string | null;
  storedSceneNumber: string | null;
  factLines: string[];
  blockedSubjects: string[];
  blockReason: string | null;
  coverageOverride: boolean;
};

export async function loadShotSceneState(
  supabase: SupabaseClient,
  input: { organizationId: string; shotId: string },
): Promise<{ ok: true; state: ShotSceneState } | { ok: false }> {
  const shot = await supabase
    .from("shots")
    .select("episode_id, scene_asset_id, scene_number, coverage_override")
    .eq("id", input.shotId)
    .eq("organization_id", input.organizationId)
    .maybeSingle();
  const shotRow = shot.data as {
    episode_id?: unknown;
    scene_asset_id?: unknown;
    scene_number?: unknown;
    coverage_override?: unknown;
  } | null;
  if (
    shot.error ||
    !shotRow ||
    typeof shotRow.episode_id !== "string" ||
    typeof shotRow.coverage_override !== "boolean"
  ) {
    return { ok: false };
  }

  const storedSceneNumber = typeof shotRow.scene_number === "string" ? shotRow.scene_number : null;
  const coverageOverride = shotRow.coverage_override;
  const empty: ShotSceneState = {
    sceneNumber: sceneNumberPattern.test(storedSceneNumber ?? "") ? storedSceneNumber : null,
    storedSceneNumber,
    factLines: [],
    blockedSubjects: [],
    blockReason: null,
    coverageOverride,
  };

  const episode = await supabase
    .from("episodes")
    .select("script")
    .eq("id", shotRow.episode_id)
    .eq("organization_id", input.organizationId)
    .maybeSingle();
  const script = (episode.data as { script?: unknown } | null)?.script;
  if (episode.error || typeof script !== "string") return { ok: false };

  const sceneId = typeof shotRow.scene_asset_id === "string" ? shotRow.scene_asset_id : null;
  let sceneNumber = empty.sceneNumber;
  if (sceneId) {
    const scene = await supabase
      .from("assets")
      .select("name, facts")
      .eq("id", sceneId)
      .eq("organization_id", input.organizationId)
      .maybeSingle();
    const sceneRow = scene.data as { name?: unknown; facts?: unknown } | null;
    if (scene.error || !sceneRow || typeof sceneRow.name !== "string") return { ok: false };
    const facts = stringFacts(sceneRow.facts);
    const place = boundScenePlace({ name: sceneRow.name, location: facts.location, time: facts.time });
    sceneNumber = sceneNumberForShot({
      script,
      location: place.location,
      time: place.time,
      stored: storedSceneNumber,
    });
  }

  const factRows = await supabase
    .from("facts")
    .select("id, episode_id, kind, subject, statement, still_true, source_episode_id, from_scene, until_scene")
    .eq("episode_id", shotRow.episode_id)
    .eq("organization_id", input.organizationId);
  if (factRows.error || !Array.isArray(factRows.data)) return { ok: false };
  const facts = factRows.data.flatMap((row) => {
    const fact = mapFactRow(row);
    return fact ? [fact] : [];
  });

  const performers = await supabase
    .from("shot_performers")
    .select("asset_id")
    .eq("shot_id", input.shotId)
    .eq("organization_id", input.organizationId);
  const props = await supabase
    .from("shot_props")
    .select("asset_id")
    .eq("shot_id", input.shotId)
    .eq("organization_id", input.organizationId);
  if (performers.error || props.error || !Array.isArray(performers.data) || !Array.isArray(props.data)) {
    return { ok: false };
  }
  const performerIds = idList(performers.data);
  const propIds = idList(props.data);
  const names = await assetNames(supabase, input.organizationId, [...performerIds, ...propIds]);
  if (!names) return { ok: false };

  const blockedSubjects: string[] = [];
  const reasons: string[] = [];
  if (sceneNumber) {
    collectBlocks(facts, sceneNumber, performerIds, names, "wardrobe", blockedSubjects, reasons);
    collectBlocks(facts, sceneNumber, propIds, names, "prop", blockedSubjects, reasons);
  }

  const refs = await supabase
    .from("shot_refs")
    .select("blocked, block_reason")
    .eq("shot_id", input.shotId)
    .eq("organization_id", input.organizationId);
  if (refs.error || !Array.isArray(refs.data)) return { ok: false };
  for (const row of refs.data) {
    if (!row || typeof row !== "object") continue;
    const record = row as { blocked?: unknown; block_reason?: unknown };
    const reason = typeof record.block_reason === "string" ? record.block_reason : null;
    if (record.blocked === true && isReferenceStateReason(reason) && reason && !reasons.includes(reason.trim())) {
      reasons.push(reason.trim());
    }
  }

  const factLines = sceneNumber ? shotFactLines(facts, sceneNumber) : [];
  return {
    ok: true,
    state: {
      sceneNumber,
      storedSceneNumber,
      factLines,
      blockedSubjects,
      blockReason: coverageOverride ? null : (reasons[0] ?? null),
      coverageOverride,
    },
  };
}

function collectBlocks(
  facts: readonly Fact[],
  sceneNumber: string,
  assetIds: readonly string[],
  names: ReadonlyMap<string, string>,
  kind: "wardrobe" | "prop",
  blockedSubjects: string[],
  reasons: string[],
) {
  for (const assetId of assetIds) {
    const subject = names.get(assetId);
    if (!subject) continue;
    const statement = referenceSourceStatement(facts, subject, kind);
    const block = referenceSpanBlock({ statement, facts, sceneNumber, subject });
    if (!block.blocked || !block.blockReason) continue;
    if (!blockedSubjects.includes(subject)) blockedSubjects.push(subject);
    if (!reasons.includes(block.blockReason)) reasons.push(block.blockReason);
  }
}

async function assetNames(
  supabase: SupabaseClient,
  organizationId: string,
  assetIds: readonly string[],
): Promise<Map<string, string> | null> {
  const names = new Map<string, string>();
  if (assetIds.length === 0) return names;
  const assets = await supabase
    .from("assets")
    .select("id, name, deleted_at, trashed_at")
    .eq("organization_id", organizationId)
    .in("id", [...assetIds]);
  if (assets.error || !Array.isArray(assets.data)) return null;
  for (const row of assets.data) {
    if (!row || typeof row !== "object") continue;
    const record = row as { id?: unknown; name?: unknown; deleted_at?: unknown; trashed_at?: unknown };
    if (typeof record.id !== "string" || typeof record.name !== "string") continue;
    if (record.deleted_at != null || record.trashed_at != null) continue;
    names.set(record.id, record.name);
  }
  return names;
}

function idList(rows: unknown[]): string[] {
  return rows.flatMap((row) => {
    const assetId = (row as { asset_id?: unknown } | null)?.asset_id;
    return typeof assetId === "string" ? [assetId] : [];
  });
}

function stringFacts(value: unknown): Record<string, string | null> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const facts: Record<string, string | null> = {};
  for (const [key, item] of Object.entries(value)) {
    facts[key] = typeof item === "string" ? item : null;
  }
  return facts;
}
