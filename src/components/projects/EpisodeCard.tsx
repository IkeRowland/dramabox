"use client";

import { useState } from "react";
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
import { trashDeleteLabel } from "../../lib/projects/trash";
import { StatusChip } from "../ui/StatusChip";
import { SecondaryButton } from "../ui/SecondaryButton";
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
  trashedAt: string | null;
};

const chipStatus: Record<Episode["status"], EpisodeCardStatus> = {
  draft: "not-started",
  locked: "in-progress",
  done: "completed",
};

export function EpisodeCard({
  projectId,
  episode,
  selected,
  pending,
  onSelectedChange,
  onRestore,
  onDelete,
}: {
  projectId: string;
  episode: ProjectEpisodeCard;
  selected: boolean;
  pending: boolean;
  onSelectedChange: (checked: boolean) => void;
  onRestore: () => void;
  onDelete: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const status = chipStatus[episode.status] ?? episodeCardStatus(episode.status);
  const trashed = episode.trashedAt != null;

  return (
    <article className="relative flex h-full flex-col gap-3 rounded-card border border-border bg-raised p-4 shadow-card">
      <div className="flex items-start gap-3 pr-8">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-small bg-raised-3 text-xs font-bold tracking-wide text-text">
          {positionLabel(episode.position)}
        </span>
        <h2 className="min-w-0 flex-1 truncate pt-0.5 text-sm font-bold tracking-[-0.02em] text-text">
          {episode.title}
        </h2>
        <StatusChip status={status} />
      </div>
      <label className="absolute top-4 right-4 flex size-5 items-center justify-center">
        <span className="sr-only">Select {episode.title}</span>
        <input
          type="checkbox"
          checked={selected}
          disabled={pending}
          onChange={(event) => onSelectedChange(event.target.checked)}
          className="size-4"
        />
      </label>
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
      {trashed ? (
        <p className="text-xs text-text-muted">{trashDeleteLabel(episode.trashedAt ?? "")}</p>
      ) : null}
      <div className="mt-auto flex items-center justify-between gap-3">
        {trashed ? (
          <div className="flex flex-wrap gap-2">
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
        ) : (
          <>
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
          </>
        )}
      </div>
    </article>
  );
}
