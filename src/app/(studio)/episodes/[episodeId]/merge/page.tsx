import { Suspense } from "react";
import { MergeExport } from "../../../../../components/merge/MergeExport";
import { BlockedRow } from "../../../../../components/studio/BlockedRow";
import { StudioShell } from "../../../../../components/studio/StudioShell";
import { stageBlocks } from "../../../../../components/studio/stage-blocks";
import { isStageBlocked } from "../../../../../lib/studio/frame";
import { SuspendedAccount } from "../../../../../components/studio/SuspendedAccount";
import { EpisodeNotFound } from "../episode-not-found";
import { loadEpisode } from "../load-episode";

export default function MergePage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm">Loading episode…</p>}>
      <MergeStage params={params} />
    </Suspense>
  );
}

async function MergeStage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  const { episodeId } = await params;
  const loaded = await loadEpisode(episodeId);
  if (loaded === "suspended") return <SuspendedAccount />;
  if (!loaded) return <EpisodeNotFound />;

  const episode = loaded.episode;
  const blocked = isStageBlocked("merge", {
    rawText: episode.rawText,
    scriptLockedAt: episode.scriptLockedAt,
    status: episode.status,
  });
  const block = stageBlocks.merge;
  return (
    <StudioShell projectId={loaded.season.projectId} episode={episode} stagePath="/merge">
      <MergeExport>
        {blocked ? (
          <BlockedRow
            reason={block.reason}
            href={`/episodes/${episode.id}${block.path}`}
            linkLabel={block.linkLabel}
          />
        ) : null}
      </MergeExport>
    </StudioShell>
  );
}
