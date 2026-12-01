import { addEpisodeLabel, nextEpisodePosition } from "../../lib/projects/episode-card";
import { AddEpisodeForm } from "../../app/(studio)/(chrome)/projects/[projectId]/add-episode-form";
import { EpisodeCard, type ProjectEpisodeCard } from "./EpisodeCard";

export function EpisodeGrid({
  projectId,
  seasonId,
  episodes,
}: {
  projectId: string;
  seasonId: string;
  episodes: ProjectEpisodeCard[];
}) {
  const nextPosition = nextEpisodePosition(episodes.map((episode) => episode.position));

  return (
    <ul
      aria-label="Episodes"
      className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] items-stretch gap-4"
    >
      {episodes.map((episode) => (
        <li key={episode.id} className="min-w-0">
          <EpisodeCard projectId={projectId} episode={episode} />
        </li>
      ))}
      <li className="min-w-0">
        <AddEpisodeForm
          projectId={projectId}
          seasonId={seasonId}
          variant="card"
          label={addEpisodeLabel(nextPosition)}
        />
      </li>
    </ul>
  );
}
