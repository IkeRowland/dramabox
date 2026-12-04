import Link from "next/link";
import { AddEpisodeForm } from "../../app/(studio)/(chrome)/projects/[projectId]/add-episode-form";
import {
  EditProjectButton,
  type ProjectStyleChoice,
} from "../../app/(studio)/(chrome)/projects/[projectId]/edit-project-form";
import { PromptPackChoice } from "../../app/(studio)/(chrome)/projects/[projectId]/set-prompt-pack-form";
import { ArrowLeftIcon, CharactersIcon, EpisodesIcon, ScenesIcon } from "./icons";

export function ProjectSummaryBar({
  name,
  styleName,
  episodeCount,
  projectId,
  seasonId,
  visualStyleId,
  aspectLabel,
  styles,
  promptPacks,
  promptPackId = null,
}: {
  name: string;
  styleName: string | null;
  episodeCount: number;
  projectId: string;
  seasonId: string | null;
  visualStyleId: string;
  aspectLabel: string;
  styles: ProjectStyleChoice[];
  promptPacks?: { id: string; name: string }[];
  promptPackId?: string | null;
}) {
  const packs = promptPacks ?? [];
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-card border border-border bg-raised px-5 py-4">
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
        <Link
          href="/projects"
          aria-label="Back to Projects"
          className="inline-flex size-9 items-center justify-center rounded-full text-text transition-colors hover:bg-raised-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ArrowLeftIcon />
        </Link>
        <h1 className="truncate text-lg font-bold tracking-[-0.02em] text-text">{name}</h1>
        <EditProjectButton
          projectId={projectId}
          name={name}
          visualStyleId={visualStyleId}
          aspectLabel={aspectLabel}
          styles={styles}
        />
        <span className={styleName ? "text-sm font-medium text-accent" : "text-sm text-text-muted"}>
          {styleName ?? "Visual style unavailable"}
        </span>
        {promptPacks ? (
          <PromptPackChoice projectId={projectId} promptPackId={promptPackId} packs={packs} />
        ) : null}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted">
          <span className="inline-flex items-center gap-1">
            <CharactersIcon />
            0 characters
          </span>
          <span className="inline-flex items-center gap-1">
            <ScenesIcon />
            0 scenes
          </span>
          <span className="inline-flex items-center gap-1">
            <EpisodesIcon />
            {episodeCount} episodes
          </span>
        </p>
      </div>
      {seasonId ? (
        <AddEpisodeForm projectId={projectId} seasonId={seasonId} variant="button" />
      ) : null}
    </div>
  );
}
