import Link from "next/link";
import { StatusChip } from "../ui/StatusChip";
import {
  coverUsesPlaceholder,
  formatProjectDate,
  projectCountLine,
  type LauncherProject,
} from "../../lib/projects/launcher";
import { ClockIcon } from "./icons";

function coverStyle(coverPath: string): { backgroundImage: string } {
  const safe = coverPath.replace(/["\\\n\r]/g, "");
  return { backgroundImage: `url("${safe}")` };
}

export function ProjectCard({ project }: { project: LauncherProject }) {
  const date = formatProjectDate(project.createdAt);
  const cover = project.coverPath;

  return (
    <Link
      href={`/projects/${project.id}`}
      className="flex flex-col overflow-hidden rounded-card border border-border bg-raised shadow-card outline-none transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-accent"
    >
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
      </div>
    </Link>
  );
}
