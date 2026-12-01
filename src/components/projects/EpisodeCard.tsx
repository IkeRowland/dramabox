import Link from "next/link";
import {
  durationLine,
  episodeCardStatus,
  mergeLine,
  positionLabel,
  scriptLine,
  type EpisodeCardStatus,
} from "../../lib/projects/episode-card";
import type { Episode } from "../../lib/domain/episode";
import { StatusChip } from "../ui/StatusChip";
import { EpisodeResolutionForm } from "./EpisodeResolutionForm";
import { ArrowRightIcon, ClockIcon, MergeIcon, ScriptIcon } from "./icons";

export type ProjectEpisodeCard = {
  id: string;
  position: number;
  title: string;
  resolution: string;
  status: Episode["status"];
  script: string;
  merged: boolean;
  duration: string | null;
};

const chipStatus: Record<Episode["status"], EpisodeCardStatus> = {
  draft: "not-started",
  locked: "in-progress",
  done: "completed",
};

export function EpisodeCard({
  projectId,
  episode,
}: {
  projectId: string;
  episode: ProjectEpisodeCard;
}) {
  const status = chipStatus[episode.status] ?? episodeCardStatus(episode.status);

  return (
    <article className="flex h-full flex-col gap-3 rounded-card border border-border bg-raised p-4 shadow-card">
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-small bg-raised-3 text-xs font-bold tracking-wide text-text">
          {positionLabel(episode.position)}
        </span>
        <h2 className="min-w-0 flex-1 truncate pt-0.5 text-sm font-bold tracking-[-0.02em] text-text">
          {episode.title}
        </h2>
        <StatusChip status={status} />
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
        <span className="inline-flex items-center gap-1">
          <ClockIcon />
          {durationLine(episode.duration)}
        </span>
        <span className="inline-flex items-center gap-1">
          <ScriptIcon />
          {scriptLine(episode.script)}
        </span>
        <span className="inline-flex items-center gap-1">
          <MergeIcon />
          {mergeLine(episode.merged)}
        </span>
      </p>
      <div className="mt-auto flex items-center justify-between gap-3">
        <EpisodeResolutionForm
          projectId={projectId}
          episodeId={episode.id}
          resolution={episode.resolution}
        />
        <Link
          href={`/episodes/${episode.id}/raw`}
          className="inline-flex h-[30px] shrink-0 items-center gap-1 rounded-pill bg-raised-3 px-3 text-sm font-medium text-accent transition-colors hover:bg-raised-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Open studio
          <ArrowRightIcon />
        </Link>
      </div>
    </article>
  );
}
