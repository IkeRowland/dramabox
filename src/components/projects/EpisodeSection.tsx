"use client";

import { useState } from "react";
import {
  deleteTrashedEpisodes,
  emptyEpisodeTrash,
  restoreEpisodes,
  trashEpisodes,
} from "../../app/(studio)/(chrome)/projects/trash-actions";
import { addEpisodeLabel, nextEpisodePosition } from "../../lib/projects/episode-card";
import { AddEpisodeForm } from "../../app/(studio)/(chrome)/projects/[projectId]/add-episode-form";
import { EpisodeCard, type ProjectEpisodeCard } from "./EpisodeCard";
import { TrashMenus, TrashNotice, useCollectionTrash } from "./TrashMenus";

export function EpisodeSection({
  projectId,
  seasonId,
  episodes,
}: {
  projectId: string;
  seasonId: string;
  episodes: ProjectEpisodeCard[];
}) {
  const [viewingTrash, setViewingTrash] = useState(false);
  const visible = episodes.filter((episode) => (episode.trashedAt != null) === viewingTrash);
  const trash = useCollectionTrash(visible.map((episode) => episode.id));
  const nextPosition = nextEpisodePosition(episodes.map((episode) => episode.position));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label="Episode actions" className="flex flex-wrap items-center gap-1">
          <TrashMenus
            viewingTrash={viewingTrash}
            visibleCount={visible.length}
            selectedCount={trash.selectedCount}
            allSelected={trash.allSelected}
            pending={trash.pending}
            confirm={trash.confirm}
            onShowTrash={() => setViewingTrash(true)}
            onSelectAll={trash.selectAll}
            onTrashSelected={() => trash.run(() => trashEpisodes(projectId, trash.selectedIds))}
            onRestoreSelected={() => trash.run(() => restoreEpisodes(projectId, trash.selectedIds))}
            onAskDeleteSelected={() => trash.setConfirm("delete")}
            onDeleteSelected={() =>
              trash.run(() => deleteTrashedEpisodes(projectId, trash.selectedIds))
            }
            onAskEmpty={() => trash.setConfirm("empty")}
            onEmpty={() => trash.run(() => emptyEpisodeTrash(projectId))}
            onCancelConfirm={() => trash.setConfirm(null)}
          />
        </div>
        <TrashNotice viewingTrash={viewingTrash} error={trash.error} />
      </div>
      {visible.length === 0 && viewingTrash ? (
        <p className="text-sm text-text-muted">Trash is empty.</p>
      ) : (
        <ul
          aria-label="Episodes"
          className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] items-stretch gap-4"
        >
          {visible.map((episode) => (
            <li key={episode.id} className="min-w-0">
              <EpisodeCard
                projectId={projectId}
                episode={episode}
                selected={trash.selected.has(episode.id)}
                pending={trash.pending}
                onSelectedChange={(checked) => trash.toggle(episode.id, checked)}
                onRestore={() => trash.run(() => restoreEpisodes(projectId, [episode.id]))}
                onDelete={() => trash.run(() => deleteTrashedEpisodes(projectId, [episode.id]))}
              />
            </li>
          ))}
          {viewingTrash ? null : (
            <li className="min-w-0">
              <AddEpisodeForm
                projectId={projectId}
                seasonId={seasonId}
                variant="card"
                label={addEpisodeLabel(nextPosition)}
              />
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
