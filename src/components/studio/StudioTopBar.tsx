import Link from "next/link";
import { EpisodeResolutionForm } from "../projects/EpisodeResolutionForm";
import type { Job } from "../../lib/domain/job";
import {
  grokKeySettingsHref,
  planSettingsHref,
  studioGrokKeyLabel,
  type StudioPlanLabel,
} from "../../lib/jobs/generation-gate";
import { studioGrokBalanceLabel } from "../../lib/organizations/grok-key";
import type { StudioModelNames } from "../../lib/models/rules";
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
  jobs,
  jobsLoadFailed,
  models,
  planLabel,
  grokKeySaved,
  grokBalanceUsd,
}: {
  projectId: string;
  episodeId: string;
  title: string;
  episodeLabel: string;
  phase: string;
  countLine: string;
  resolution: string;
  jobs: readonly Job[];
  jobsLoadFailed: boolean;
  models: StudioModelNames;
  planLabel: StudioPlanLabel;
  grokKeySaved: boolean;
  grokBalanceUsd: number | null;
}) {
  const keyLabel = grokKeySaved
    ? grokBalanceUsd === null
      ? "Grok Bal: —"
      : studioGrokBalanceLabel(grokBalanceUsd)
    : studioGrokKeyLabel(false);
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
        <ModelPill kind="Text" draftName={models.text.draft} finalName={models.text.final} />
        <ModelPill kind="Image" draftName={models.image.draft} finalName={models.image.final} />
        <ModelPill kind="Video" draftName={models.video.draft} finalName={models.video.final} />
        <div className="flex shrink-0 items-center gap-2">
          <span aria-hidden="true" className="text-xs text-text-muted">
            Resolution
          </span>
          <EpisodeResolutionForm projectId={projectId} episodeId={episodeId} resolution={resolution} />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {planLabel === "No plan" ? (
          <Link
            href={planSettingsHref}
            className="shrink-0 rounded-pill bg-raised-3 px-2.5 py-1 text-xs font-medium text-text hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            No plan
          </Link>
        ) : (
          <span className="shrink-0 rounded-pill bg-raised-3 px-2.5 py-1 text-xs font-medium text-text">
            {planLabel}
          </span>
        )}
        {grokKeySaved ? (
          <span className="shrink-0 rounded-pill bg-raised-3 px-2.5 py-1 text-xs font-medium text-text">
            {keyLabel}
          </span>
        ) : (
          <Link
            href={grokKeySettingsHref}
            className="shrink-0 rounded-pill bg-raised-3 px-2.5 py-1 text-xs font-medium text-text hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {keyLabel}
          </Link>
        )}
        <span aria-label="English" className="px-1 text-sm font-medium text-text">
          EN
        </span>
        <ReloadEpisodeButton variant="icon" />
        <TasksDrawer jobs={jobs} loadFailed={jobsLoadFailed} />
      </div>
    </header>
  );
}
