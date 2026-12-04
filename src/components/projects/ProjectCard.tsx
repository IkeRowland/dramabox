"use client";

import { useState } from "react";
import Link from "next/link";
import { StatusChip } from "../ui/StatusChip";
import { SecondaryButton } from "../ui/SecondaryButton";
import {
  coverUsesPlaceholder,
  formatProjectDate,
  projectCountLine,
  type LauncherProject,
} from "../../lib/projects/launcher";
import { trashDeleteLabel } from "../../lib/projects/trash";
import { ClockIcon } from "./icons";

function coverStyle(coverPath: string): { backgroundImage: string } {
  const safe = coverPath.replace(/["\\\n\r]/g, "");
  return { backgroundImage: `url("${safe}")` };
}

function Cover({ project }: { project: LauncherProject }) {
  const cover = project.coverPath;
  return (
    <div className="relative aspect-video">
      {coverUsesPlaceholder(cover) ? (
        <div className="flex size-full items-center justify-center bg-gradient-to-b from-raised-2 to-canvas">
          <span className="h-1 w-12 rounded-pill bg-accent" />
        </div>
      ) : (
        <div className="size-full bg-cover bg-center" style={coverStyle(cover ?? "")} />
      )}
      <span className="absolute top-3 left-3">
        <StatusChip status={project.status} />
      </span>
      <span className="absolute right-3 bottom-3 rounded-pill bg-black/60 px-2 py-0.5 text-xs text-white">
        {project.aspectRatio}
      </span>
    </div>
  );
}

function CardBody({ project }: { project: LauncherProject }) {
  const date = formatProjectDate(project.createdAt);
  return (
    <div className="flex flex-col gap-2 p-4">
      <h2 className="truncate text-base font-bold tracking-[-0.02em] text-text">{project.name}</h2>
      <span className="w-fit max-w-full truncate rounded-pill bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent">
        {project.styleName}
      </span>
      <p className="text-xs text-text-muted">{projectCountLine(project)}</p>
      {date ? (
        <p className="flex items-center gap-1.5 text-xs text-text-faint">
          <ClockIcon />
          <time dateTime={project.createdAt}>{date}</time>
        </p>
      ) : null}
      {project.trashedAt ? (
        <p className="text-xs text-text-muted">{trashDeleteLabel(project.trashedAt)}</p>
      ) : null}
    </div>
  );
}

export function ProjectCard({
  project,
  selected,
  pending,
  onSelectedChange,
  onRestore,
  onDelete,
}: {
  project: LauncherProject;
  selected: boolean;
  pending: boolean;
  onSelectedChange: (checked: boolean) => void;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const trashed = project.trashedAt != null;

  return (
    <article className="relative flex flex-col overflow-hidden rounded-card border border-border bg-raised shadow-card">
      {trashed ? (
        <>
          <Cover project={project} />
          <CardBody project={project} />
          <div className="flex flex-wrap gap-2 px-4 pb-4">
            <SecondaryButton type="button" size="compact" disabled={pending} onClick={onRestore}>
              Restore
            </SecondaryButton>
            {armed ? (
              <>
                <SecondaryButton
                  type="button"
                  size="compact"
                  className="text-danger"
                  disabled={pending}
                  onClick={onDelete}
                >
                  Delete forever
                </SecondaryButton>
                <SecondaryButton type="button" size="compact" disabled={pending} onClick={() => setArmed(false)}>
                  Cancel
                </SecondaryButton>
              </>
            ) : (
              <SecondaryButton
                type="button"
                size="compact"
                className="text-danger"
                disabled={pending}
                onClick={() => setArmed(true)}
              >
                Delete
              </SecondaryButton>
            )}
          </div>
        </>
      ) : (
        <Link
          href={`/projects/${project.id}`}
          className="flex flex-col outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <Cover project={project} />
          <CardBody project={project} />
        </Link>
      )}
      <label className="absolute top-3 right-3 z-10 flex size-8 items-center justify-center rounded-small bg-black/55">
        <span className="sr-only">Select {project.name}</span>
        <input
          type="checkbox"
          checked={selected}
          disabled={pending}
          onChange={(event) => onSelectedChange(event.target.checked)}
          className="size-4"
        />
      </label>
    </article>
  );
}
