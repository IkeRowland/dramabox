import type { Fact } from "../domain/fact";
import { createAdminClient } from "../supabase/admin";
import type { createClient } from "../supabase/server";
import { coveredSceneIds, sceneNumbersForAsset } from "./scene-state";

type MemberClient = Awaited<ReturnType<typeof createClient>>;

function projectIdFrom(value: unknown): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  const projectId = (row as { project_id?: unknown }).project_id;
  return typeof projectId === "string" ? projectId : null;
}

function stringFact(facts: unknown, key: string): string {
  if (!facts || typeof facts !== "object" || Array.isArray(facts)) return "";
  const value = (facts as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

export async function markCoveredSceneStills(
  supabase: MemberClient,
  organizationId: string,
  episodeId: string,
  span: Pick<Fact, "fromScene" | "untilScene" | "stillTrue">,
): Promise<void> {
  const episode = await supabase
    .from("episodes")
    .select("id, script, organization_id, seasons(project_id)")
    .eq("id", episodeId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  const episodeRow = episode.data as {
    id?: unknown;
    script?: unknown;
    organization_id?: unknown;
    seasons?: unknown;
  } | null;
  const projectId = projectIdFrom(episodeRow?.seasons);
  if (
    episode.error ||
    !episodeRow ||
    episodeRow.id !== episodeId ||
    episodeRow.organization_id !== organizationId ||
    !projectId
  ) {
    return;
  }

  const script = typeof episodeRow.script === "string" ? episodeRow.script : "";
  const assets = await supabase
    .from("assets")
    .select("id, kind, name, facts, deleted_at, trashed_at")
    .eq("project_id", projectId)
    .eq("organization_id", organizationId)
    .eq("kind", "scene");
  if (assets.error || !Array.isArray(assets.data)) return;

  const scenes: { id: string; sceneNumbers: string[] }[] = [];
  for (const row of assets.data) {
    if (!row || typeof row !== "object") continue;
    const record = row as {
      id?: unknown;
      kind?: unknown;
      name?: unknown;
      facts?: unknown;
      deleted_at?: unknown;
      trashed_at?: unknown;
    };
    if (record.kind !== "scene" || typeof record.id !== "string" || typeof record.name !== "string") continue;
    if (record.deleted_at != null || record.trashed_at != null) continue;
    const sceneNumbers = sceneNumbersForAsset(script, {
      name: record.name,
      location: stringFact(record.facts, "location"),
      time: stringFact(record.facts, "time"),
    });
    if (sceneNumbers.length === 0) continue;
    scenes.push({ id: record.id, sceneNumbers });
  }

  const ids = coveredSceneIds(scenes, span);
  if (ids.length === 0) return;

  const admin = createAdminClient();
  const stale = await admin
    .from("assets")
    .update({ prompt_stale: true })
    .in("id", ids)
    .eq("organization_id", organizationId)
    .eq("kind", "scene");
  if (stale.error) return;

  await admin
    .from("asset_files")
    .update({ approved: false })
    .in("asset_id", ids)
    .eq("organization_id", organizationId)
    .eq("role", "still")
    .eq("approved", true);
}
