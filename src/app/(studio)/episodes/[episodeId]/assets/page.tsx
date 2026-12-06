import { Suspense } from "react";
import { AssetProduction } from "../../../../../components/assets/AssetProduction";
import { BlockedRow } from "../../../../../components/studio/BlockedRow";
import { StudioShell } from "../../../../../components/studio/StudioShell";
import { stageBlocks } from "../../../../../components/studio/stage-blocks";
import { SuspendedAccount } from "../../../../../components/studio/SuspendedAccount";
import { favoritesForOrganization } from "../../../../../lib/assets/favorites";
import { shownOnEpisode } from "../../../../../lib/assets/library-edit";
import type { LinkedAsset, OpenBlank, PlaceSummary, SceneSide, SiteSummary } from "../../../../../lib/assets/production";
import { preferredSceneNumber, sceneNumbersForAsset } from "../../../../../lib/assets/scene-state";
import { previewStoragePath } from "../../../../../lib/assets/sheet";
import { createAdminClient } from "../../../../../lib/supabase/admin";
import type { Fact } from "../../../../../lib/domain/fact";
import type { ExtractKind } from "../../../../../lib/domain/job";
import { isStageBlocked } from "../../../../../lib/studio/frame";
import { createClient } from "../../../../../lib/supabase/server";
import { EpisodeNotFound } from "../episode-not-found";
import { loadEpisode, loadEpisodeFacts } from "../load-episode";

const extractKinds: readonly ExtractKind[] = ["character", "scene", "prop"];

function isExtractKind(value: unknown): value is ExtractKind {
  return value === "character" || value === "scene" || value === "prop";
}

function stringFacts(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const facts: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string") facts[key] = item;
  }
  return facts;
}

function firstRecord(value: unknown): Record<string, unknown> | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  return row as Record<string, unknown>;
}

function mapSheetFiles(value: unknown): NonNullable<LinkedAsset["files"]> {
  if (!Array.isArray(value)) return [];
  const files: Array<{ id: string; role: "front" | "angle" | "still" | "voice_sample"; storagePath: string; approved: boolean; createdAt: string }> = [];
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const file = row as {
      id?: unknown;
      role?: unknown;
      storage_path?: unknown;
      approved?: unknown;
      created_at?: unknown;
    };
    if (file.role !== "front" && file.role !== "angle" && file.role !== "still" && file.role !== "voice_sample") continue;
    if (typeof file.id !== "string" || typeof file.storage_path !== "string") continue;
    files.push({
      id: file.id,
      role: file.role,
      storagePath: file.storage_path,
      approved: file.approved === true,
      createdAt: typeof file.created_at === "string" ? file.created_at : "",
    });
  }
  files.sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  return files.map((file) => ({
    id: file.id,
    role: file.role,
    storagePath: file.storagePath,
    approved: file.approved,
  }));
}

function mapCast(rows: unknown, organizationId: string, projectId: string): LinkedAsset[] {
  if (!Array.isArray(rows)) return [];
  const cast: LinkedAsset[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const asset = row as {
      id?: unknown;
      project_id?: unknown;
      organization_id?: unknown;
      kind?: unknown;
      name?: unknown;
      deleted_at?: unknown;
      trashed_at?: unknown;
    };
    if (asset.organization_id !== organizationId || asset.project_id !== projectId) continue;
    if (!shownOnEpisode({ deletedAt: asset.deleted_at, trashedAt: asset.trashed_at })) continue;
    if (!isExtractKind(asset.kind) || typeof asset.id !== "string" || typeof asset.name !== "string") continue;
    cast.push({
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      facts: {},
      prompt: "",
    });
  }
  cast.sort((left, right) => {
    if (left.name < right.name) return -1;
    if (right.name < left.name) return 1;
    return 0;
  });
  return cast;
}

function mapLinked(rows: unknown, organizationId: string, projectId: string): LinkedAsset[] {
  if (!Array.isArray(rows)) return [];
  const linked: LinkedAsset[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const asset = firstRecord((row as { assets?: unknown }).assets);
    if (!asset) continue;
    if (asset.organization_id !== organizationId || asset.project_id !== projectId) continue;
    if (!shownOnEpisode({ deletedAt: asset.deleted_at, trashedAt: asset.trashed_at })) continue;
    if (!isExtractKind(asset.kind) || typeof asset.id !== "string" || typeof asset.name !== "string") continue;
    linked.push({
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      facts: stringFacts(asset.facts),
      prompt: typeof asset.prompt === "string" ? asset.prompt : "",
      promptStale: asset.prompt_stale === true,
      sheetApprovedAt: typeof asset.sheet_approved_at === "string" ? asset.sheet_approved_at : null,
      files: mapSheetFiles(asset.asset_files),
      speechNote: asset.kind === "character" && typeof asset.speech_note === "string" ? asset.speech_note : "",
      speechSample: asset.kind === "character" && typeof asset.speech_sample === "string" ? asset.speech_sample : "",
      placeId: asset.kind === "scene" && typeof asset.place_id === "string" ? asset.place_id : null,
      siteId: asset.kind === "scene" && typeof asset.site_id === "string" ? asset.site_id : null,
      side: asset.kind === "scene" ? sceneSideValue(asset.side) : null,
    });
  }
  linked.sort((left, right) => {
    if (left.name < right.name) return -1;
    if (right.name < left.name) return 1;
    return 0;
  });
  return linked;
}

function mapExtractJobs(rows: unknown): {
  openKinds: ExtractKind[];
  contradictions: Partial<Record<ExtractKind, string>>;
  started: Partial<Record<ExtractKind, string>>;
} {
  const open = new Set<ExtractKind>();
  const newest = new Map<ExtractKind, { at: string; reason: string }>();
  const runningAt = new Map<ExtractKind, string>();
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const record = row as {
        extract_kind?: unknown;
        status?: unknown;
        failure_reason?: unknown;
        created_at?: unknown;
      };
      if (!isExtractKind(record.extract_kind)) continue;
      if (record.status === "queued" || record.status === "running") {
        open.add(record.extract_kind);
        const at = typeof record.created_at === "string" ? record.created_at : "";
        const currentAt = runningAt.get(record.extract_kind);
        if (at !== "" && (!currentAt || currentAt < at)) runningAt.set(record.extract_kind, at);
      }
      if (
        typeof record.failure_reason !== "string" ||
        !record.failure_reason.startsWith("This extraction contradicts")
      ) {
        continue;
      }
      const at = typeof record.created_at === "string" ? record.created_at : "";
      const current = newest.get(record.extract_kind);
      if (!current || current.at < at) {
        newest.set(record.extract_kind, { at, reason: record.failure_reason });
      }
    }
  }
  const contradictions: Partial<Record<ExtractKind, string>> = {};
  for (const kind of extractKinds) {
    const stored = newest.get(kind);
    if (stored) contradictions[kind] = stored.reason;
  }
  return {
    openKinds: extractKinds.filter((kind) => open.has(kind)),
    contradictions,
    started: Object.fromEntries(runningAt) as Partial<Record<ExtractKind, string>>,
  };
}

function sceneSideValue(value: unknown): SceneSide | null {
  if (value === "interior" || value === "exterior") return value;
  return null;
}

function mapSites(rows: unknown, organizationId: string, projectId: string): SiteSummary[] {
  if (!Array.isArray(rows)) return [];
  const sites: SiteSummary[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as {
      id?: unknown;
      place_id?: unknown;
      project_id?: unknown;
      organization_id?: unknown;
      name?: unknown;
      kind?: unknown;
      materials?: unknown;
      condition?: unknown;
    };
    if (record.organization_id !== organizationId || record.project_id !== projectId) continue;
    if (record.kind !== "home" && record.kind !== "public") continue;
    if (
      typeof record.id !== "string" ||
      typeof record.place_id !== "string" ||
      typeof record.name !== "string" ||
      typeof record.materials !== "string" ||
      typeof record.condition !== "string"
    ) {
      continue;
    }
    sites.push({
      id: record.id,
      placeId: record.place_id,
      name: record.name,
      kind: record.kind,
      materials: record.materials,
      condition: record.condition,
    });
  }
  sites.sort((left, right) => {
    if (left.name < right.name) return -1;
    if (right.name < left.name) return 1;
    return 0;
  });
  return sites;
}

function mapPlaces(rows: unknown, organizationId: string, projectId: string): PlaceSummary[] {
  if (!Array.isArray(rows)) return [];
  const places: PlaceSummary[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as {
      id?: unknown;
      project_id?: unknown;
      organization_id?: unknown;
      name?: unknown;
      light?: unknown;
      ground?: unknown;
      movement?: unknown;
      distinguish?: unknown;
    };
    if (record.organization_id !== organizationId || record.project_id !== projectId) continue;
    if (
      typeof record.id !== "string" ||
      typeof record.name !== "string" ||
      typeof record.light !== "string" ||
      typeof record.ground !== "string" ||
      typeof record.movement !== "string" ||
      typeof record.distinguish !== "string"
    ) {
      continue;
    }
    places.push({
      id: record.id,
      name: record.name,
      light: record.light,
      ground: record.ground,
      movement: record.movement,
      distinguish: record.distinguish,
    });
  }
  places.sort((left, right) => {
    if (left.name < right.name) return -1;
    if (right.name < left.name) return 1;
    return 0;
  });
  return places;
}

const blankFieldOrder = ["age impression", "hair", "build", "materials"];

function mapOpenBlanks(rows: unknown, assetIds: ReadonlySet<string>): OpenBlank[] {
  if (!Array.isArray(rows)) return [];
  const blanks: OpenBlank[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as { id?: unknown; asset_id?: unknown; field?: unknown; status?: unknown };
    if (record.status !== "open") continue;
    if (typeof record.id !== "string" || typeof record.asset_id !== "string" || typeof record.field !== "string") {
      continue;
    }
    if (!assetIds.has(record.asset_id)) continue;
    blanks.push({ id: record.id, assetId: record.asset_id, field: record.field });
  }
  blanks.sort((left, right) => {
    const leftOrder = blankFieldOrder.indexOf(left.field);
    const rightOrder = blankFieldOrder.indexOf(right.field);
    const byField = (leftOrder === -1 ? blankFieldOrder.length : leftOrder) - (rightOrder === -1 ? blankFieldOrder.length : rightOrder);
    if (byField !== 0) return byField;
    if (left.field < right.field) return -1;
    if (right.field < left.field) return 1;
    return 0;
  });
  return blanks;
}

async function signedPreviews(paths: readonly string[]): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((path) => path !== ""))];
  const urls = new Map<string, string>();
  if (unique.length === 0) return urls;
  try {
    const admin = createAdminClient();
    const signed = await admin.storage.from("productions").createSignedUrls(unique, 60 * 60);
    for (const item of signed.data ?? []) {
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
    }
  } catch {
    return urls;
  }
  return urls;
}

function mapPromptJobs(rows: unknown): { openIds: string[]; failures: Map<string, string>; started: Map<string, string> } {
  if (!Array.isArray(rows)) return { openIds: [], failures: new Map(), started: new Map() };
  const jobs: { assetId: string; status: string; reason: string; createdAt: string }[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const record = row as { asset_id?: unknown; status?: unknown; failure_reason?: unknown; created_at?: unknown };
    if (typeof record.asset_id !== "string" || typeof record.status !== "string") continue;
    jobs.push({
      assetId: record.asset_id,
      status: record.status,
      reason: typeof record.failure_reason === "string" ? record.failure_reason.trim() : "",
      createdAt: typeof record.created_at === "string" ? record.created_at : "",
    });
  }
  jobs.sort((left, right) => (left.createdAt < right.createdAt ? 1 : left.createdAt > right.createdAt ? -1 : 0));
  const openIds: string[] = [];
  const started = new Map<string, string>();
  const failures = new Map<string, string>();
  const seen = new Set<string>();
  for (const job of jobs) {
    if (seen.has(job.assetId)) continue;
    seen.add(job.assetId);
    if (job.status === "queued" || job.status === "running") {
      openIds.push(job.assetId);
      if (job.createdAt !== "") started.set(job.assetId, job.createdAt);
    } else if (job.status === "failed" && job.reason !== "") failures.set(job.assetId, job.reason);
  }
  return { openIds, failures, started };
}

export default function AssetsPage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm">Loading episode…</p>}>
      <AssetsStage params={params} />
    </Suspense>
  );
}

async function AssetsStage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  const { episodeId } = await params;
  const loaded = await loadEpisode(episodeId);
  if (loaded === "suspended") return <SuspendedAccount />;
  if (!loaded) return <EpisodeNotFound />;

  const episode = loaded.episode;
  const blocked = isStageBlocked("assets", {
    rawText: episode.rawText,
    scriptLockedAt: episode.scriptLockedAt,
    status: episode.status,
  });
  const block = stageBlocks.assets;
  let assets: LinkedAsset[] = [];
  let places: PlaceSummary[] = [];
  let sites: SiteSummary[] = [];
  let openKinds: ExtractKind[] = [];
  let openKindStarted: Partial<Record<ExtractKind, string>> = {};
  let openPromptIds: string[] = [];
  let openBlanks: OpenBlank[] = [];
  let contradictions: Partial<Record<ExtractKind, string>> = {};
  let aspectRatio: "16:9" | "9:16" = "16:9";
  let cast: LinkedAsset[] = [];
  let seasonFacts: Fact[] = [];
  if (!blocked) {
    const supabase = await createClient();
    const factsPromise = loadEpisodeFacts(episode.id, episode.organizationId);
    const project = await supabase
      .from("projects")
      .select("aspect_ratio")
      .eq("id", loaded.season.projectId)
      .maybeSingle();
    const ratio = (project.data as { aspect_ratio?: unknown } | null)?.aspect_ratio;
    if (ratio === "9:16" || ratio === "16:9") aspectRatio = ratio;
    const linked = await supabase
      .from("episode_assets")
      .select(
        "asset_id, assets(id, project_id, organization_id, kind, name, facts, prompt, prompt_stale, sheet_approved_at, deleted_at, trashed_at, place_id, site_id, side, speech_note, speech_sample, asset_files(id, role, storage_path, approved, created_at))",
      )
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId);
    if (!linked.error) {
      assets = mapLinked(linked.data, episode.organizationId, loaded.season.projectId).map((asset) => {
        if (asset.kind !== "scene") return asset;
        return {
          ...asset,
          sceneNumber: preferredSceneNumber(
            sceneNumbersForAsset(episode.script, {
              name: asset.name,
              location: asset.facts.location,
              time: asset.facts.time,
            }),
          ),
        };
      });
    }
    seasonFacts = await factsPromise;
    const projectAssets = await supabase
      .from("assets")
      .select("id, project_id, organization_id, kind, name, deleted_at, trashed_at")
      .eq("project_id", loaded.season.projectId)
      .eq("organization_id", episode.organizationId);
    if (!projectAssets.error) {
      const linkedIds = new Set(assets.map((asset) => asset.id));
      cast = mapCast(projectAssets.data, episode.organizationId, loaded.season.projectId).filter(
        (asset) => !linkedIds.has(asset.id),
      );
    }
    const jobs = await supabase
      .from("jobs")
      .select("extract_kind, status, failure_reason, created_at")
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId)
      .eq("stage", "extract");
    if (!jobs.error) {
      const mapped = mapExtractJobs(jobs.data);
      openKinds = mapped.openKinds;
      openKindStarted = mapped.started;
      contradictions = mapped.contradictions;
    }
    const promptJobs = await supabase
      .from("jobs")
      .select("asset_id, status, failure_reason, created_at")
      .eq("episode_id", episode.id)
      .eq("organization_id", episode.organizationId)
      .eq("stage", "prompt");
    if (!promptJobs.error) {
      const mappedPrompts = mapPromptJobs(promptJobs.data);
      openPromptIds = mappedPrompts.openIds;
      assets = assets.map((asset) => {
        const started = mappedPrompts.started.get(asset.id);
        const failure = asset.prompt.trim() !== "" ? undefined : mappedPrompts.failures.get(asset.id);
        return {
          ...asset,
          promptFailure: failure,
          activityStartedAt: started ?? asset.activityStartedAt,
        };
      });
    }
    if (assets.length > 0) {
      const pictureJobs = await supabase
        .from("jobs")
        .select("asset_id, status, failure_reason, created_at")
        .eq("organization_id", episode.organizationId)
        .in(
          "asset_id",
          assets.map((asset) => asset.id),
        )
        .in("stage", ["sheet", "still"]);
      if (!pictureJobs.error) {
        const mappedPictures = mapPromptJobs(pictureJobs.data);
        assets = assets.map((asset) => {
          const busy = mappedPictures.openIds.includes(asset.id);
          const failure = mappedPictures.failures.get(asset.id);
          const hasPicture = previewStoragePath(asset.kind, asset.files ?? []) !== null;
          const started = mappedPictures.started.get(asset.id);
          return {
            ...asset,
            pictureBusy: busy,
            activityStartedAt: busy && started ? started : asset.activityStartedAt,
            pictureFailure: !busy && !hasPicture && failure ? failure : undefined,
          };
        });
      }
      const previews = await signedPreviews(
        assets.flatMap((asset) => {
          const path = previewStoragePath(asset.kind, asset.files ?? []);
          return path ? [path] : [];
        }),
      );
      if (previews.size > 0) {
        assets = assets.map((asset) => {
          const path = previewStoragePath(asset.kind, asset.files ?? []);
          const previewUrl = path ? previews.get(path) : undefined;
          return previewUrl ? { ...asset, previewUrl } : asset;
        });
      }
    }
    const placeRows = await supabase
      .from("places")
      .select("id, project_id, organization_id, name, light, ground, movement, distinguish")
      .eq("project_id", loaded.season.projectId)
      .eq("organization_id", episode.organizationId);
    if (!placeRows.error) {
      places = mapPlaces(placeRows.data, episode.organizationId, loaded.season.projectId);
    }
    const siteRows = await supabase
      .from("sites")
      .select("id, place_id, project_id, organization_id, name, kind, materials, condition")
      .eq("project_id", loaded.season.projectId)
      .eq("organization_id", episode.organizationId);
    if (!siteRows.error) {
      sites = mapSites(siteRows.data, episode.organizationId, loaded.season.projectId);
    }
    const favoriteRows = await supabase
      .from("favorites")
      .select("organization_id, asset_id")
      .eq("organization_id", episode.organizationId)
      .not("asset_id", "is", null);
    if (!favoriteRows.error) {
      const favoriteIds = new Set(
        favoritesForOrganization(
          (favoriteRows.data ?? []).flatMap((row) => {
            const record = row as { organization_id?: unknown; asset_id?: unknown };
            if (typeof record.organization_id !== "string" || typeof record.asset_id !== "string") return [];
            return [{ organizationId: record.organization_id, assetId: record.asset_id }];
          }),
          episode.organizationId,
        ).map((row) => row.assetId),
      );
      assets = assets.map((asset) => ({ ...asset, favorite: favoriteIds.has(asset.id) }));
    }
    if (assets.length > 0) {
      const blankRows = await supabase
        .from("asset_blanks")
        .select("id, asset_id, field, status")
        .eq("status", "open")
        .in(
          "asset_id",
          assets.map((asset) => asset.id),
        );
      if (!blankRows.error) {
        openBlanks = mapOpenBlanks(blankRows.data, new Set(assets.map((asset) => asset.id)));
      }
    }
  }
  return (
    <StudioShell
      projectId={loaded.season.projectId}
      episode={episode}
      stagePath="/assets"
    >
      <AssetProduction
        scriptLocked={!blocked}
        projectId={loaded.season.projectId}
        episodeId={episode.id}
        assets={assets}
        openKinds={openKinds}
        openKindStarted={openKindStarted}
        openPromptIds={openPromptIds}
        contradictions={contradictions}
        places={places}
        sites={sites}
        openBlanks={openBlanks}
        aspectRatio={aspectRatio}
        cast={cast}
        seasonFacts={seasonFacts}
      >
        {blocked ? (
          <BlockedRow
            reason={block.reason}
            href={`/episodes/${episode.id}${block.path}`}
            linkLabel={block.linkLabel}
          />
        ) : null}
      </AssetProduction>
    </StudioShell>
  );
}
