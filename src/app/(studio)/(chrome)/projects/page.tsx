import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { AspectRatio } from "../../../../lib/domain/project";
import { createClient } from "../../../../lib/supabase/server";

type ProjectCard = {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  styleName: string;
  episodeCount: number;
};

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

function countEpisodes(seasons: unknown): number {
  const seasonRows = Array.isArray(seasons) ? seasons : seasons ? [seasons] : [];
  let count = 0;
  for (const season of seasonRows) {
    if (!season || typeof season !== "object" || !("episodes" in season)) continue;
    const episodes = (season as { episodes: unknown }).episodes;
    if (Array.isArray(episodes)) {
      count += episodes.length;
    } else if (episodes && typeof episodes === "object") {
      count += 1;
    }
  }
  return count;
}

export default function ProjectsPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-16">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Start a project and lock the frame you will deliver.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm">Loading projects…</p>}>
        <ProjectLauncher />
      </Suspense>
    </main>
  );
}

async function ProjectLauncher() {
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

  if (membership.data.length !== 1) {
    return (
      <p role="alert" className="text-sm">
        You cannot open projects for this account.
      </p>
    );
  }

  const listed = await supabase
    .from("projects")
    .select("id, name, aspect_ratio, created_at, visual_styles(name), seasons(episodes(id))")
    .order("created_at", { ascending: false });

  if (listed.error) {
    return (
      <p role="alert" className="text-sm">
        Projects could not be loaded.
      </p>
    );
  }

  const projects: ProjectCard[] = [];
  for (const row of listed.data ?? []) {
    const record = row as {
      id: string;
      name: string;
      aspect_ratio: string;
      visual_styles: { name: string } | { name: string }[] | null;
      seasons: unknown;
    };
    if (!isAspectRatio(record.aspect_ratio)) continue;
    projects.push({
      id: record.id,
      name: record.name,
      aspectRatio: record.aspect_ratio,
      styleName: relatedName(record.visual_styles) ?? "Visual style unavailable",
      episodeCount: countEpisodes(record.seasons),
    });
  }

  if ((listed.data ?? []).length > 0 && projects.length === 0) {
    return (
      <p role="alert" className="text-sm">
        Projects could not be loaded.
      </p>
    );
  }

  if (projects.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          You have no projects yet.
        </p>
        <Link
          href="/projects/new"
          className="w-fit rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background"
        >
          New Project
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/projects/new"
        className="w-fit rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background"
      >
        New Project
      </Link>
      <ul className="flex flex-col gap-4">
        {projects.map((project) => (
          <li key={project.id}>
            <article className="flex flex-col gap-3 border border-zinc-200 p-4 dark:border-zinc-800">
              <div
                className="aspect-video w-full bg-zinc-100 dark:bg-zinc-900"
                aria-hidden="true"
              />
              <h2 className="text-lg font-medium">
                <Link href={`/projects/${project.id}`}>{project.name}</Link>
              </h2>
              <p className="text-sm">Not started</p>
              <p className="text-sm">{project.styleName}</p>
              <p className="text-sm">{project.aspectRatio}</p>
              <p className="text-sm">Characters 0</p>
              <p className="text-sm">Scenes 0</p>
              <p className="text-sm">Episodes {project.episodeCount}</p>
            </article>
          </li>
        ))}
      </ul>
    </div>
  );
}
