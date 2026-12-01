import { Suspense } from "react";
import { BlockedRow } from "../../../../../components/studio/BlockedRow";
import { StudioShell } from "../../../../../components/studio/StudioShell";
import { stageBlocks } from "../../../../../components/studio/stage-blocks";
import { EpisodeNotFound } from "../episode-not-found";
import { loadEpisode } from "../load-episode";

export default function ScriptPage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm">Loading episode…</p>}>
      <ScriptStage params={params} />
    </Suspense>
  );
}

async function ScriptStage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  const { episodeId } = await params;
  const loaded = await loadEpisode(episodeId);
  if (!loaded) return <EpisodeNotFound />;

  const block = stageBlocks.rewrite;
  return (
    <StudioShell
      projectId={loaded.season.projectId}
      episode={loaded.episode}
      stagePath="/script"
    >
      <BlockedRow
        reason={block.reason}
        href={`/episodes/${loaded.episode.id}${block.path}`}
        linkLabel={block.linkLabel}
      />
    </StudioShell>
  );
}
