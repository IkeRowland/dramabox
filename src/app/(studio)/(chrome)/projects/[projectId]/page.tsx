import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError, requireMember } from "../../../../../lib/auth/require-member";
import type { Episode, Season } from "../../../../../lib/domain/episode";
import type { AspectRatio } from "../../../../../lib/domain/project";
import { createClient } from "../../../../../lib/supabase/server";
import { AddEpisodeForm } from "./add-episode-form";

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

function statusLabel(status: Episode["status"]): "Draft" | "Locked" | "Done" {
  if (status === "locked") return "Locked";
  if (status === "done") return "Done";
  return "Draft";
}

function isEpisodeStatus(value: string): value is Episode["status"] {
  return value === "draft" || value === "locked" || value === "done";
}

function librarySelected(tab: string | string[] | undefined): boolean {
  const value = Array.isArray(tab) ? tab[0] : tab;
  return value === "library";
}

function ProjectNotFound() {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-2xl font-semibold tracking-tight">Project</h1>
      <p className="text-sm">This project could not be found.</p>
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
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 px-6 py-16">
      <Suspense fallback={<p className="text-sm">Loading project…</p>}>
        <ProjectDetails params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

type EpisodeRow = {
  id: string;
  season_id: string;
  organization_id: string;
  position: number;
  title: string;
  resolution: string;
  status: string;
};

type SeasonRow = {
  id: string;
  project_id: string;
  organization_id: string;
  position: number;
  boundary: string;
  episodes: EpisodeRow[] | EpisodeRow | null;
};

function episodeRows(value: EpisodeRow[] | EpisodeRow | null): EpisodeRow[] {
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

  const membership = await supabase
    .from("memberships")
    .select("organization_id")
    .eq("user_id", data.user.id);

  if (membership.error) {
    return (
      <p role="alert" className="text-sm">
        Your membership could not be loaded.
      </p>
    );
  }

  if (!membership.data || membership.data.length === 0) {
    redirect("/settings");
  }

  let member: Awaited<ReturnType<typeof requireMember>>;
  try {
    member = await requireMember();
  } catch (error) {
    if (error instanceof ApiError && error.code === "forbidden") {
      redirect("/settings");
    }
    if (error instanceof ApiError && error.code === "unauthenticated") {
      redirect("/sign-in");
    }
    throw error;
  }

  const loaded = await supabase
    .from("projects")
    .select("id, organization_id, name, aspect_ratio, visual_styles(name)")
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
    visual_styles: { name: string } | { name: string }[] | null;
  };

  if (row.organization_id !== member.organizationId || !isAspectRatio(row.aspect_ratio)) {
    return <ProjectNotFound />;
  }

  const seasonsLoaded = await supabase
    .from("seasons")
    .select(
      "id, project_id, organization_id, position, boundary, episodes(id, season_id, organization_id, position, title, resolution, status)",
    )
    .eq("project_id", projectId)
    .order("position", { ascending: true });

  if (seasonsLoaded.error) {
    return (
      <div className="flex flex-col gap-3">
        <ProjectHeading
          name={row.name}
          styleName={relatedName(row.visual_styles)}
          aspectRatio={row.aspect_ratio}
          projectId={row.id}
          showLibrary={showLibrary}
        />
        <p role="alert" className="text-sm">
          Seasons could not be loaded.
        </p>
      </div>
    );
  }

  const seasons: Array<Season & { episodes: Episode[] }> = [];
  for (const seasonRow of (seasonsLoaded.data ?? []) as SeasonRow[]) {
    if (
      seasonRow.organization_id !== member.organizationId ||
      seasonRow.project_id !== row.id
    ) {
      continue;
    }

    const episodes: Episode[] = [];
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
        seasonId: episodeRow.season_id,
        organizationId: episodeRow.organization_id,
        position: episodeRow.position,
        title: episodeRow.title,
        resolution: episodeRow.resolution,
        rawText: "",
        script: "",
        scriptLockedAt: null,
        status: episodeRow.status,
      });
    }
    episodes.sort((left, right) => left.position - right.position);

    seasons.push({
      id: seasonRow.id,
      projectId: seasonRow.project_id,
      organizationId: seasonRow.organization_id,
      position: seasonRow.position,
      boundary: seasonRow.boundary,
      episodes,
    });
  }
  seasons.sort((left, right) => left.position - right.position);

  const styleName = relatedName(row.visual_styles);

  return (
    <div className="flex flex-col gap-6">
      <ProjectHeading
        name={row.name}
        styleName={styleName}
        aspectRatio={row.aspect_ratio}
        projectId={row.id}
        showLibrary={showLibrary}
      />
      {showLibrary ? (
        <p className="text-sm">Extraction comes after a locked script.</p>
      ) : seasons.length === 0 ? (
        <p className="text-sm">This project has no season.</p>
      ) : (
        <div className="flex flex-col gap-8">
          {seasons.map((season) => (
            <section key={season.id} className="flex flex-col gap-4">
              <h2 className="text-lg font-medium">Season {season.position}</h2>
              <ul className="flex flex-col gap-3">
                {season.episodes.map((episode) => (
                  <li key={episode.id}>
                    <article className="flex flex-col gap-2 border border-zinc-200 p-4 dark:border-zinc-800">
                      <h3 className="text-base font-medium">{episode.title}</h3>
                      <p className="text-sm">{statusLabel(episode.status)}</p>
                      <p className="text-sm">{episode.resolution}</p>
                      <Link
                        href={`/episodes/${episode.id}/raw`}
                        className="w-fit text-sm font-medium underline"
                      >
                        Open Studio
                      </Link>
                    </article>
                  </li>
                ))}
              </ul>
              <AddEpisodeForm projectId={row.id} seasonId={season.id} />
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function ProjectHeading({
  name,
  styleName,
  aspectRatio,
  projectId,
  showLibrary,
}: {
  name: string;
  styleName: string | null;
  aspectRatio: AspectRatio;
  projectId: string;
  showLibrary: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{name}</h1>
      <p className="text-sm">{styleName ?? "Visual style unavailable"}</p>
      <p className="text-sm">Aspect ratio {aspectRatio}</p>
      <nav aria-label="Project sections" className="flex gap-4">
        <Link
          href={`/projects/${projectId}`}
          aria-current={showLibrary ? undefined : "page"}
          className={showLibrary ? "text-sm" : "text-sm font-semibold underline"}
        >
          Episodes
        </Link>
        <Link
          href={`/projects/${projectId}?tab=library`}
          aria-current={showLibrary ? "page" : undefined}
          className={showLibrary ? "text-sm font-semibold underline" : "text-sm"}
        >
          Asset Library
        </Link>
      </nav>
    </div>
  );
}
