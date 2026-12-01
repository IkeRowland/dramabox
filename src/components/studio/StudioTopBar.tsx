import Link from "next/link";
import { EpisodeResolutionForm } from "../projects/EpisodeResolutionForm";
import type { Job } from "../../lib/domain/job";
import { ModelPill } from "./ModelPill";
import { ReloadEpisodeButton } from "./ReloadEpisodeButton";
import { TasksDrawer } from "./TasksDrawer";
import { BackIcon } from "./icons";

export function StudioTopBar({
  projectId,
  episodeId,
  title,
  episodeLabel,
  phase,
  countLine,
  resolution,
  creditLine,
  jobs,
  jobsLoadFailed,
}: {
  projectId: string;
  episodeId: string;
  title: string;
  episodeLabel: string;
  phase: string;
  countLine: string;
  resolution: string;
  creditLine: string;
  jobs: readonly Job[];
  jobsLoadFailed: boolean;
}) {
  return (
    <header className="flex h-14 w-full min-w-0 shrink-0 items-center gap-3 overflow-hidden border-b border-border px-4">
      <div className="flex min-w-0 shrink items-center gap-3 overflow-hidden">
        <Link
          href={`/projects/${projectId}`}
          className="inline-flex shrink-0 items-center gap-1 rounded-pill px-1 text-sm text-text-muted hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <BackIcon />
          Back to project
        </Link>
        <p className="min-w-0 shrink truncate text-sm font-bold tracking-[-0.02em] text-text">{title}</p>
        <span className="shrink-0 rounded-pill bg-raised-3 px-2.5 py-1 text-xs font-medium text-text">
          {episodeLabel}
        </span>
        <span className="shrink-0 rounded-pill bg-accent/15 px-2.5 py-1 text-xs font-medium text-accent">
          {phase}
        </span>
        <p className="shrink-0 text-xs whitespace-nowrap text-text-muted">{countLine}</p>
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
        <ModelPill kind="Text" />
        <ModelPill kind="Image" />
        <ModelPill kind="Video" />
        <div className="flex shrink-0 items-center gap-2">
          <span aria-hidden="true" className="text-xs text-text-muted">
            Resolution
          </span>
          <EpisodeResolutionForm projectId={projectId} episodeId={episodeId} resolution={resolution} />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span aria-label="English" className="px-1 text-sm font-medium text-text">
          EN
        </span>
        <ReloadEpisodeButton variant="icon" />
        <TasksDrawer jobs={jobs} loadFailed={jobsLoadFailed} />
        <span className="rounded-pill bg-raised-3 px-3 py-1 text-xs text-text-muted">{creditLine}</span>
      </div>
    </header>
  );
}
