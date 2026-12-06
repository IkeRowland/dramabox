import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import {
  AssetLibraryPanel,
  type LibraryAsset,
} from "../../../../../components/projects/AssetLibraryPanel";
import { EpisodeSection } from "../../../../../components/projects/EpisodeSection";
import type { ProjectEpisodeCard } from "../../../../../components/projects/EpisodeCard";
import { ProjectScriptProgress } from "../../../../../components/projects/ProjectScriptProgress";
import { ProjectSectionTabs } from "../../../../../components/projects/ProjectSectionTabs";
import { ProjectSummaryBar } from "../../../../../components/projects/ProjectSummaryBar";
import type { ProjectStyleChoice } from "./edit-project-form";
import {
  AccountStatusUnavailable,
  SuspendedAccount,
} from "../../../../../components/studio/SuspendedAccount";
import { ApiError, callerIsSuspended, requireMember } from "../../../../../lib/auth/require-member";
import type { Episode, Season } from "../../../../../lib/domain/episode";
import type { AspectRatio } from "../../../../../lib/domain/project";
import { favoritesForOrganization } from "../../../../../lib/assets/favorites";
import { preferredSceneNumber, sceneNumbersForAsset } from "../../../../../lib/assets/scene-state";
import { durationFromTargetSeconds, mergeExists, readTargetSeconds } from "../../../../../lib/projects/episode-card";
import { parseProjectScriptJob, type ProjectScriptJobState } from "../../../../../lib/script/project-script-job";
import { createClient } from "../../../../../lib/supabase/server";

function factText(facts: unknown, key: string): string {
  if (!facts || typeof facts !== "object" || Array.isArray(facts)) return "";
  const value = (facts as Record<string, unknown>)[key];
  return typeof value === "string" ? value : "";
}

function relatedName(
  value: { name: string } | { name: string }[] | null,
): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row.name !== "string" || row.name.trim() === "") return null;
  return row.name;
}

function isAspectRatio(value: string): value is AspectRatio {
  return value === "16:9" || value === "9:16";
}

function aspectLabel(value: AspectRatio): string {
  return value === "16:9" ? "16:9 landscape" : "9:16 portrait";
}

function styleChoices(
  rows: unknown,
  current: { id: string; name: string | null },
): ProjectStyleChoice[] {
  const choices: ProjectStyleChoice[] = [];
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (!row || typeof row !== "object") continue;
      const record = row as { id?: unknown; name?: unknown; prompt_fragment?: unknown };
      if (typeof record.id !== "string" || typeof record.name !== "string" || record.name.trim() === "") {
        continue;
      }
      if (typeof record.prompt_fragment !== "string" || record.prompt_fragment.trim() === "") continue;
      choices.push({ id: record.id, name: record.name });
    }
  }
  if (current.name && !choices.some((style) => style.id === current.id)) {
    choices.unshift({ id: current.id, name: current.name });
  }
  return choices;
}

function isEpisodeStatus(value: string): value is Episode["status"] {
  return value === "draft" || value === "locked" || value === "done";
}

function librarySelected(tab: string | string[] | undefined): boolean {
  const value = Array.isArray(tab) ? tab[0] : tab;
  return value === "library";
}

function ProjectFrame({ children }: { children: ReactNode }) {
  return (
    <main className="flex h-[calc(100dvh-3.5rem)] w-full flex-col overflow-hidden px-8 py-8">
      {children}
    </main>
  );
}

function ProjectNotFound() {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-lg font-bold tracking-[-0.02em] text-text">Project</h1>
      <p className="text-sm text-text-muted">This project could not be found.</p>
    </div>
  );
}

export default function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  return (
    <ProjectFrame>
      <Suspense fallback={<p className="text-sm text-text-muted">Loading project…</p>}>
        <ProjectDetails params={params} searchParams={searchParams} />
      </Suspense>
    </ProjectFrame>
  );
}

type JobRow = {
  stage: string;
  status: string;
};

type EpisodeRow = {
  id: string;
  season_id: string;
  organization_id: string;
  position: number;
  title: string;
  resolution: string;
  script: string | null;
  status: string;
  target_seconds: unknown;
  trashed_at: string | null;
  jobs: JobRow[] | JobRow | null;
};

type SeasonRow = {
  id: string;
  project_id: string;
  organization_id: string;
  position: number;
  boundary: string;
  world_rules: string;
  episodes: EpisodeRow[] | EpisodeRow | null;
};

function episodeRows(value: EpisodeRow[] | EpisodeRow | null): EpisodeRow[] {
  if (Array.isArray(value)) return value;
  if (value) return [value];
  return [];
}

function jobRows(value: JobRow[] | JobRow | null): JobRow[] {
  if (Array.isArray(value)) return value;
  if (value) return [value];
  return [];
}

async function ProjectDetails({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const [{ projectId }, query] = await Promise.all([params, searchParams]);
  const showLibrary = librarySelected(query.tab);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  let access: "open" | "suspended" | "unavailable" = "open";
  try {
    if (await callerIsSuspended()) access = "suspended";
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    access = "unavailable";
  }
  if (access === "suspended") return <SuspendedAccount />;
  if (access === "unavailable") return <AccountStatusUnavailable />;

  const membership = await supabase
    .from("memberships")
    .select("organization_id")
    .eq("user_id", data.user.id);

  if (membership.error) {
    return (
      <p role="alert" className="text-sm text-danger">
        Your membership could not be loaded.
      </p>
    );
  }

  if (!membership.data || membership.data.length === 0) {
    redirect("/settings");
  }

  let memberResult: Awaited<ReturnType<typeof requireMember>> | "suspended";
  try {
    memberResult = await requireMember();
  } catch (error) {
    if (error instanceof ApiError && error.code === "suspended") {
      memberResult = "suspended";
    } else if (error instanceof ApiError && error.code === "forbidden") {
      redirect("/settings");
    } else if (error instanceof ApiError && error.code === "unauthenticated") {
      redirect("/sign-in");
    } else {
      throw error;
    }
  }
  if (memberResult === "suspended") return <SuspendedAccount />;
  const member = memberResult;

  await supabase.rpc("purge_expired_trash");

  const loaded = await supabase
    .from("projects")
    .select("id, organization_id, name, aspect_ratio, prompt_pack_id, visual_style_id, visual_styles(name)")
    .eq("id", projectId)
    .maybeSingle();

  if (loaded.error || !loaded.data) {
    return <ProjectNotFound />;
  }

  const row = loaded.data as {
    id: string;
    organization_id: string;
    name: string;
    aspect_ratio: string;
    prompt_pack_id: string | null;
    visual_style_id: string;
    visual_styles: { name: string } | { name: string }[] | null;
  };

  if (
    row.organization_id !== member.organizationId ||
    !isAspectRatio(row.aspect_ratio) ||
    typeof row.visual_style_id !== "string"
  ) {
    return <ProjectNotFound />;
  }

  const [seasonsLoaded, packsLoaded, assetsLoaded, stylesLoaded, favoritesLoaded] = await Promise.all([
    supabase
      .from("seasons")
      .select(
        "id, project_id, organization_id, position, boundary, world_rules, episodes(id, season_id, organization_id, position, title, resolution, script, status, target_seconds, trashed_at, jobs(stage, status))",
      )
      .eq("project_id", projectId)
      .order("position", { ascending: true }),
    supabase
      .from("prompt_packs")
      .select("id, name")
      .eq("organization_id", member.organizationId)
      .order("name")
      .order("id"),
    supabase
      .from("assets")
      .select("id, kind, name, trashed_at, prompt, prompt_stale, facts")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .order("name"),
    supabase
      .from("visual_styles")
      .select("id, name, prompt_fragment, position")
      .eq("organization_id", member.organizationId)
      .is("retired_at", null)
      .order("position", { ascending: true }),
    supabase
      .from("favorites")
      .select("organization_id, asset_id")
      .eq("organization_id", member.organizationId)
      .not("asset_id", "is", null),
  ]);

  const styleName = relatedName(row.visual_styles);
  const styles = styleChoices(stylesLoaded.error ? [] : stylesLoaded.data, {
    id: row.visual_style_id,
    name: styleName,
  });
  const projectEdit = {
    visualStyleId: row.visual_style_id,
    aspectLabel: aspectLabel(row.aspect_ratio),
    styles,
  };
  const promptPackId = typeof row.prompt_pack_id === "string" ? row.prompt_pack_id : null;
  const promptPacks = packsLoaded.error
    ? null
    : ((packsLoaded.data ?? []) as Array<{ id: string; name: string }>).flatMap((pack) => {
        if (typeof pack.id !== "string" || typeof pack.name !== "string") return [];
        return [{ id: pack.id, name: pack.name }];
      });
  const packChoice =
    promptPacks === null ? {} : { promptPacks, promptPackId };

  if (seasonsLoaded.error) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-5">
        <ProjectSummaryBar
          name={row.name}
          styleName={styleName}
          episodeCount={0}
          projectId={row.id}
          seasonId={null}
          {...projectEdit}
          {...packChoice}
        />
        <ProjectSectionTabs
          projectId={row.id}
          showLibrary={showLibrary}
          episodeCount={0}
          libraryCount={0}
        />
        <p role="alert" className="text-sm text-danger">
          Seasons could not be loaded.
        </p>
      </div>
    );
  }

  const seasons: Array<Season & { episodes: ProjectEpisodeCard[] }> = [];
  for (const seasonRow of (seasonsLoaded.data ?? []) as SeasonRow[]) {
    if (
      seasonRow.organization_id !== member.organizationId ||
      seasonRow.project_id !== row.id
    ) {
      continue;
    }

    const episodes: ProjectEpisodeCard[] = [];
    for (const episodeRow of episodeRows(seasonRow.episodes)) {
      if (
        episodeRow.organization_id !== member.organizationId ||
        episodeRow.season_id !== seasonRow.id ||
        !isEpisodeStatus(episodeRow.status)
      ) {
        continue;
      }
      episodes.push({
        id: episodeRow.id,
        position: episodeRow.position,
        title: episodeRow.title,
        resolution: episodeRow.resolution,
        status: episodeRow.status,
        script: typeof episodeRow.script === "string" ? episodeRow.script : "",
        merged: mergeExists(jobRows(episodeRow.jobs)),
        duration: durationFromTargetSeconds(readTargetSeconds(episodeRow.target_seconds)),
        trashedAt: typeof episodeRow.trashed_at === "string" ? episodeRow.trashed_at : null,
      });
    }
    episodes.sort((left, right) => left.position - right.position);

    seasons.push({
      id: seasonRow.id,
      projectId: seasonRow.project_id,
      organizationId: seasonRow.organization_id,
      position: seasonRow.position,
      boundary: seasonRow.boundary,
      worldRules: typeof seasonRow.world_rules === "string" ? seasonRow.world_rules : "",
      episodes,
    });
  }
  seasons.sort((left, right) => left.position - right.position);

  const episodeIds = seasons.flatMap((season) => season.episodes.map((episode) => episode.id));
  let scriptJob: {
    id: string;
    status: string;
    failureReason: string | null;
    createdAt: string | null;
    state: ProjectScriptJobState;
  } | null = null;
  if (episodeIds.length > 0) {
    const jobsLoaded = await supabase
      .from("jobs")
      .select("id, status, failure_reason, output_text, created_at")
      .in("episode_id", episodeIds)
      .eq("organization_id", member.organizationId)
      .eq("stage", "rewrite")
      .order("created_at", { ascending: false });
    if (!jobsLoaded.error && Array.isArray(jobsLoaded.data)) {
      for (const job of jobsLoaded.data) {
        const record = job as {
          id?: unknown;
          status?: unknown;
          failure_reason?: unknown;
          output_text?: unknown;
          created_at?: unknown;
        };
        if (typeof record.id !== "string" || typeof record.status !== "string") continue;
        const state = parseProjectScriptJob(
          typeof record.output_text === "string" ? record.output_text : null,
          row.id,
        );
        if (!state) continue;
        scriptJob = {
          id: record.id,
          status: record.status,
          failureReason: typeof record.failure_reason === "string" ? record.failure_reason : null,
          createdAt: typeof record.created_at === "string" ? record.created_at : null,
          state,
        };
        break;
      }
    }
  }

  const current = seasons[0] ?? null;
  const episodes = current?.episodes ?? [];
  const activeEpisodes = episodes.filter((episode) => episode.trashedAt == null);
  const scriptHref = activeEpisodes[0] ? `/episodes/${activeEpisodes[0].id}/script` : null;
  const favoriteAssetIds = new Set(
    favoritesLoaded.error
      ? []
      : favoritesForOrganization(
          (favoritesLoaded.data ?? []).flatMap((row) => {
            const record = row as { organization_id?: unknown; asset_id?: unknown };
            if (typeof record.organization_id !== "string" || typeof record.asset_id !== "string") return [];
            return [{ organizationId: record.organization_id, assetId: record.asset_id }];
          }),
          member.organizationId,
        ).map((row) => row.assetId),
  );
  const scripts = seasons.flatMap((season) =>
    season.episodes.filter((episode) => episode.trashedAt == null).map((episode) => episode.script),
  );
  const libraryAssets: LibraryAsset[] = [];
  if (!assetsLoaded.error) {
    for (const asset of assetsLoaded.data ?? []) {
      const record = asset as {
        id?: unknown;
        kind?: unknown;
        name?: unknown;
        trashed_at?: unknown;
        prompt?: unknown;
        prompt_stale?: unknown;
        facts?: unknown;
      };
      if (typeof record.id !== "string" || typeof record.name !== "string" || record.name.trim() === "") {
        continue;
      }
      if (record.kind !== "character" && record.kind !== "scene" && record.kind !== "prop") continue;
      const location = factText(record.facts, "location");
      const time = factText(record.facts, "time");
      libraryAssets.push({
        id: record.id,
        name: record.name,
        kind: record.kind,
        trashedAt: typeof record.trashed_at === "string" ? record.trashed_at : null,
        prompt: typeof record.prompt === "string" ? record.prompt : "",
        promptStale: record.prompt_stale === true,
        favorite: favoriteAssetIds.has(record.id),
        sceneNumber:
          record.kind === "scene"
            ? preferredSceneNumber(
                scripts.flatMap((script) =>
                  sceneNumbersForAsset(script, { name: record.name as string, location, time }),
                ),
              )
            : null,
      });
    }
  }
  const pictureStarted = new Map<string, string>();
  if (libraryAssets.length > 0) {
    const pictureJobs = await supabase
      .from("jobs")
      .select("asset_id, created_at")
      .in(
        "asset_id",
        libraryAssets.map((asset) => asset.id),
      )
      .eq("organization_id", member.organizationId)
      .in("stage", ["still", "sheet"])
      .in("status", ["queued", "running"])
      .order("created_at", { ascending: false });
    if (!pictureJobs.error && Array.isArray(pictureJobs.data)) {
      for (const job of pictureJobs.data) {
        const record = job as { asset_id?: unknown; created_at?: unknown };
        if (typeof record.asset_id !== "string" || pictureStarted.has(record.asset_id)) continue;
        if (typeof record.created_at === "string") pictureStarted.set(record.asset_id, record.created_at);
      }
    }
  }
  for (const asset of libraryAssets) {
    const started = pictureStarted.get(asset.id);
    if (started) asset.pictureStartedAt = started;
  }
  const libraryCount = libraryAssets.filter((asset) => asset.trashedAt == null).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5">
      <ProjectSummaryBar
        name={row.name}
        styleName={styleName}
        episodeCount={activeEpisodes.length}
        projectId={row.id}
        seasonId={current?.id ?? null}
        {...projectEdit}
        {...packChoice}
      />
      <ProjectSectionTabs
          projectId={row.id}
          showLibrary={showLibrary}
          episodeCount={activeEpisodes.length}
          libraryCount={libraryCount}
        />
      <ProjectScriptProgress projectId={row.id} job={scriptJob} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {showLibrary ? (
          assetsLoaded.error ? (
            <p role="alert" className="text-sm text-danger">
              Assets could not be loaded.
            </p>
          ) : (
            <AssetLibraryPanel
              projectId={row.id}
              assets={libraryAssets}
              scriptHref={scriptHref}
            />
          )
        ) : current ? (
          <EpisodeSection projectId={row.id} seasonId={current.id} episodes={episodes} />
        ) : (
          <p className="text-sm text-text-muted">This project has no season.</p>
        )}
      </div>
    </div>
  );
}
