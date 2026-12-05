"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import {
  deleteTrashedProjects,
  emptyProjectTrash,
  restoreProjects,
  trashProjects,
} from "../../app/(studio)/(chrome)/projects/trash-actions";
import {
  filterLabels,
  filterOptions,
  launcherCopy,
  launcherListMessage,
  launcherStats,
  sortLabels,
  visibleProjects,
  type LauncherFilter,
  type LauncherProject,
  type LauncherSort,
  type StylePreset,
} from "../../lib/projects/launcher";
import type { FavoriteChoice } from "../../lib/assets/favorites";
import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";
import { NewProjectDialog } from "./NewProjectDialog";
import { PlusIcon, SearchIcon } from "./icons";
import { ProjectCard } from "./ProjectCard";
import { TrashMenus, TrashNotice, useCollectionTrash } from "./TrashMenus";

export function ProjectLauncher({
  projects,
  styles,
  favorites,
  visualStyleCount,
  dialogRequested,
}: {
  projects: LauncherProject[];
  styles: StylePreset[];
  favorites: FavoriteChoice[];
  visualStyleCount: number | null;
  dialogRequested: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LauncherFilter>("all");
  const [sort, setSort] = useState<LauncherSort>("updated");
  const [session, setSession] = useState({ requested: dialogRequested, open: dialogRequested });
  if (session.requested !== dialogRequested) {
    setSession({ requested: dialogRequested, open: dialogRequested });
  }
  const stats = launcherStats(projects, visualStyleCount ?? 0);
  const visible = visibleProjects(projects, { query, filter, sort });
  const trash = useCollectionTrash(visible.map((project) => project.id));
  const organizationEmpty = projects.length === 0;
  const open = session.open;

  const openDialog = useCallback(() => {
    setSession((current) => ({ ...current, open: true }));
  }, []);

  const closeDialog = useCallback(() => {
    setSession((current) => ({ ...current, open: false }));
    if (dialogRequested) router.replace("/projects", { scroll: false });
  }, [dialogRequested, router]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="text-[32px] leading-none font-bold tracking-[-0.02em] text-text">
            {launcherCopy.title}
          </h1>
          <p className="text-sm text-text-muted">{launcherCopy.promise}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2" aria-label="Project stats">
          <span className="rounded-pill border border-border bg-raised px-3 py-1 text-xs text-text-muted">
            {stats.projects} projects
          </span>
          <span className="rounded-pill border border-border bg-raised px-3 py-1 text-xs text-success">
            {stats.inProgress} in progress
          </span>
          <span className="rounded-pill border border-border bg-raised px-3 py-1 text-xs text-accent">
            {visualStyleCount == null
              ? launcherCopy.stylesUnavailable
              : `${stats.visualStyles} visual styles`}
          </span>
          {organizationEmpty ? null : (
            <PrimaryButton
              type="button"
              onClick={openDialog}
            >
              <PlusIcon />
              {launcherCopy.newProject}
            </PrimaryButton>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative block w-[280px] max-w-full shrink-0">
          <span className="sr-only">{launcherCopy.search}</span>
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-faint">
            <SearchIcon />
          </span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={launcherCopy.search}
            aria-label={launcherCopy.search}
            className="h-10 w-full rounded-pill border border-border bg-raised pr-3 pl-9 text-sm text-text outline-none placeholder:text-text-muted focus-visible:ring-2 focus-visible:ring-accent"
          />
        </label>
        <div role="group" aria-label="Status" className="flex flex-wrap items-center gap-1">
          {filterOptions.map((option) => {
            const selected = filter === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={selected}
                disabled={trash.pending}
                onClick={() => setFilter(option)}
                className={
                  selected
                    ? "h-9 rounded-pill bg-white px-3 text-sm font-medium text-[#17181a]"
                    : "h-9 rounded-pill px-3 text-sm text-text-muted hover:bg-raised-2 hover:text-text"
                }
              >
                {filterLabels[option]}
              </button>
            );
          })}
          <TrashMenus
            viewingTrash={filter === "trash"}
            visibleCount={visible.length}
            selectedCount={trash.selectedCount}
            allSelected={trash.allSelected}
            pending={trash.pending}
            confirm={trash.confirm}
            onShowTrash={() => setFilter("trash")}
            onSelectAll={trash.selectAll}
            onTrashSelected={() => trash.run(() => trashProjects(trash.selectedIds))}
            onRestoreSelected={() => trash.run(() => restoreProjects(trash.selectedIds))}
            onAskDeleteSelected={() => trash.setConfirm("delete")}
            onDeleteSelected={() => trash.run(() => deleteTrashedProjects(trash.selectedIds))}
            onAskEmpty={() => trash.setConfirm("empty")}
            onEmpty={() => trash.run(() => emptyProjectTrash())}
            onCancelConfirm={() => trash.setConfirm(null)}
          />
        </div>
        <TrashNotice viewingTrash={filter === "trash"} error={trash.error} />
        <label className="ml-auto">
          <span className="sr-only">Sort</span>
          <select
            aria-label="Sort"
            value={sort}
            onChange={(event) => setSort(event.target.value as LauncherSort)}
            className="h-10 rounded-pill border border-border bg-raised px-3 text-sm text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <option value="updated">{sortLabels.updated}</option>
            <option value="name">{sortLabels.name}</option>
          </select>
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {organizationEmpty ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
            <li className="flex min-h-[240px] flex-col items-center justify-center gap-4 rounded-card border border-dashed border-border-strong px-6 py-10 text-center">
              <p className="text-sm text-text-muted">{launcherCopy.emptyOrg}</p>
              <PrimaryButton type="button" onClick={openDialog}>
                <PlusIcon />
                {launcherCopy.newProject}
              </PrimaryButton>
            </li>
          </ul>
        ) : visible.length === 0 ? (
          <div className="flex min-h-40 max-w-md flex-col items-start gap-3">
            <p className="text-sm text-text-muted">
              {launcherListMessage(filter, query, stats.projects)}
            </p>
            {filter !== "all" ? (
              <SecondaryButton type="button" onClick={() => setFilter("all")}>
                {filterLabels.all}
              </SecondaryButton>
            ) : null}
          </div>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4 pb-4">
            {visible.map((project) => (
              <li key={project.id}>
                <ProjectCard
                  project={project}
                  selected={trash.selected.has(project.id)}
                  pending={trash.pending}
                  onSelectedChange={(checked) => trash.toggle(project.id, checked)}
                  onRestore={() => trash.run(() => restoreProjects([project.id]))}
                  onDelete={() => trash.run(() => deleteTrashedProjects([project.id]))}
                />
              </li>
            ))}
          </ul>
        )}
      </div>

      <NewProjectDialog open={open} styles={styles} favorites={favorites} onClose={closeDialog} />
    </div>
  );
}
