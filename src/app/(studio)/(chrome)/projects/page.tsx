import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { ProjectLauncher } from "../../../../components/projects/ProjectLauncher";
import { favoriteChoices, readStoredFavorite } from "../../../../lib/assets/favorites";
import {
  activeStylePresets,
  launcherCopy,
  projectFromRow,
  withStylePictures,
  type LauncherProject,
} from "../../../../lib/projects/launcher";
import {
  AccountStatusUnavailable,
  SuspendedAccount,
} from "../../../../components/studio/SuspendedAccount";
import { ApiError, callerIsSuspended } from "../../../../lib/auth/require-member";
import { createClient } from "../../../../lib/supabase/server";
import { createAdminClient } from "../../../../lib/supabase/admin";

function dialogRequested(value: string | string[] | undefined): boolean {
  const flag = Array.isArray(value) ? value[0] : value;
  return flag === "1";
}

function LauncherFrame({ children }: { children: ReactNode }) {
  return (
    <main className="flex h-[calc(100dvh-3.5rem)] w-full flex-col overflow-hidden px-8 py-8">
      {children}
    </main>
  );
}

export default function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string | string[] }>;
}) {
  return (
    <Suspense
      fallback={
        <LauncherFrame>
          <h1 className="text-[32px] leading-none font-bold tracking-[-0.02em] text-text">
            {launcherCopy.title}
          </h1>
          <p className="mt-4 text-sm text-text-muted">Loading projects…</p>
        </LauncherFrame>
      }
    >
      <ProjectsContent searchParams={searchParams} />
    </Suspense>
  );
}

async function ProjectsContent({
  searchParams,
}: {
  searchParams: Promise<{ new?: string | string[] }>;
}) {
  const [{ new: newFlag }, supabase] = await Promise.all([searchParams, createClient()]);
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
      <LauncherFrame>
        <p role="alert" className="text-sm">
          Your membership could not be loaded.
        </p>
      </LauncherFrame>
    );
  }

  if (!membership.data || membership.data.length === 0) {
    redirect("/settings");
  }

  if (membership.data.length !== 1) {
    return (
      <LauncherFrame>
        <p role="alert" className="text-sm">
          You cannot open projects for this account.
        </p>
      </LauncherFrame>
    );
  }

  const organizationId = (membership.data[0] as { organization_id?: unknown }).organization_id;
  if (typeof organizationId !== "string") {
    return (
      <LauncherFrame>
        <p role="alert" className="text-sm">
          You cannot open projects for this account.
        </p>
      </LauncherFrame>
    );
  }

  await supabase.rpc("purge_expired_trash");

  const [listed, stylesResult, referencesResult, favoritesResult] = await Promise.all([
    supabase
      .from("projects")
      .select(
        "id, name, aspect_ratio, cover_path, created_at, trashed_at, visual_styles(name), seasons(episodes(status, script, trashed_at, jobs(status)))",
      )
      .order("created_at", { ascending: false }),
    supabase
      .from("visual_styles")
      .select("id, name, prompt_fragment, look_line, description, position, retired_at")
      .is("retired_at", null),
    supabase
      .from("visual_style_references")
      .select("style_id, origin, kind, role")
      .eq("origin", "generated"),
    supabase
      .from("favorites")
      .select("id, organization_id, asset_id, prompt_pack_id, assets(name, kind), prompt_packs(name)")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false }),
  ]);

  if (listed.error) {
    return (
      <LauncherFrame>
        <p role="alert" className="text-sm">
          Projects could not be loaded.
        </p>
      </LauncherFrame>
    );
  }

  const projects: LauncherProject[] = [];
  for (const row of listed.data ?? []) {
    const project = projectFromRow(row);
    if (project) projects.push(project);
  }

  if ((listed.data ?? []).length > 0 && projects.length === 0) {
    return (
      <LauncherFrame>
        <p role="alert" className="text-sm">
          Projects could not be loaded.
        </p>
      </LauncherFrame>
    );
  }

  await signStoredCovers(projects);

  const styles = stylesResult.error
    ? []
    : withStylePictures(
        activeStylePresets(stylesResult.data ?? []),
        referencesResult.error ? [] : (referencesResult.data ?? []),
      );

  return (
    <LauncherFrame>
      {stylesResult.error ? (
        <p role="alert" className="mb-4 text-sm">
          Visual styles could not be loaded.
        </p>
      ) : null}
      <ProjectLauncher
        projects={projects}
        styles={styles}
        favorites={
          favoritesResult.error
            ? []
            : favoriteChoices(
                (favoritesResult.data ?? []).flatMap((row) => {
                  const stored = readStoredFavorite(row);
                  return stored ? [stored] : [];
                }),
                organizationId,
              )
        }
        visualStyleCount={stylesResult.error ? null : styles.length}
        dialogRequested={dialogRequested(newFlag)}
      />
    </LauncherFrame>
  );
}

async function signStoredCovers(projects: LauncherProject[]): Promise<void> {
  const stored = projects.flatMap((project) =>
    project.coverPath && !/^https?:\/\//i.test(project.coverPath) ? [project.coverPath] : [],
  );
  if (stored.length === 0) return;
  try {
    const admin = createAdminClient();
    const signed = await admin.storage.from("productions").createSignedUrls([...new Set(stored)], 60 * 60);
    const urls = new Map<string, string>();
    for (const item of signed.data ?? []) {
      if (item.path && item.signedUrl) urls.set(item.path, item.signedUrl);
    }
    for (const project of projects) {
      if (!project.coverPath || /^https?:\/\//i.test(project.coverPath)) continue;
      project.coverPath = urls.get(project.coverPath) ?? null;
    }
  } catch {
    for (const project of projects) {
      if (project.coverPath && !/^https?:\/\//i.test(project.coverPath)) project.coverPath = null;
    }
  }
}
