import type { ReactNode } from "react";
import Link from "next/link";
import { EpisodeResolutionForm } from "../projects/EpisodeResolutionForm";
import type { Job } from "../../lib/domain/job";
import {
  grokImageModelLabel,
  grokKeySettingsHref,
  grokTextModelLabel,
  planSettingsHref,
  studioGrokKeyLabel,
  type StudioPlanLabel,
} from "../../lib/jobs/generation-gate";
import { videoModelLabel } from "../../lib/shots/production";
import { GrokBalanceLabel } from "./GrokBalanceLabel";
import { ReloadEpisodeButton } from "./ReloadEpisodeButton";
import { TasksDrawer } from "./TasksDrawer";
import { BackIcon } from "./icons";

const fixedModelPills = [
  ["Text", grokTextModelLabel],
  ["Image", grokImageModelLabel],
  ["Video", videoModelLabel],
] as const;

function FixedModelPill({ kind, name }: { kind: "Text" | "Image" | "Video"; name: string }) {
  return (
    <span className="inline-flex h-8 shrink-0 items-center gap-2 rounded-pill border border-border bg-raised px-3 text-xs text-text">
      <span className="text-text-muted">{kind}</span>
      <span className="font-medium">{name}</span>
    </span>
  );
}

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
  planLabel,
  grokKeySaved,
  grokBalanceUsd,
  link,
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
  planLabel: StudioPlanLabel;
  grokKeySaved: boolean;
  grokBalanceUsd: number | null;
  link?: ReactNode;
}) {
  const keyLabel = studioGrokKeyLabel(false);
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
        {fixedModelPills.map(([kind, name]) => (
          <FixedModelPill key={kind} kind={kind} name={name} />
        ))}
        <div className="flex shrink-0 items-center gap-2">
          <span aria-hidden="true" className="text-xs text-text-muted">
            Resolution
          </span>
          <EpisodeResolutionForm projectId={projectId} episodeId={episodeId} resolution={resolution} />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {link}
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
          <GrokBalanceLabel initialUsd={grokBalanceUsd} variant="studio" />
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
