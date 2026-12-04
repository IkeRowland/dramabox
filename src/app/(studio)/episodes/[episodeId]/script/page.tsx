import { Suspense } from "react";
import { ScriptColumn } from "../../../../../components/script/ScriptColumn";
import { BlockedRow } from "../../../../../components/studio/BlockedRow";
import { StudioShell } from "../../../../../components/studio/StudioShell";
import { stageBlocks } from "../../../../../components/studio/stage-blocks";
import { rewritePhaseFor } from "../../../../../lib/jobs/quote";
import { isStageBlocked } from "../../../../../lib/studio/frame";
import { SuspendedAccount } from "../../../../../components/studio/SuspendedAccount";
import { EpisodeNotFound } from "../episode-not-found";
import { loadEpisode, loadEpisodeBeats, loadEpisodeFacts, loadFactSourceTitles, loadRewriteJobs } from "../load-episode";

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
  if (loaded === "suspended") return <SuspendedAccount />;
  if (!loaded) return <EpisodeNotFound />;

  const episode = loaded.episode;
  const blocked = isStageBlocked("script", {
    rawText: episode.rawText,
    scriptLockedAt: episode.scriptLockedAt,
    status: episode.status,
  });
  const facts = await loadEpisodeFacts(episode.id, episode.organizationId);
  const beats = await loadEpisodeBeats(episode.id, episode.organizationId);
  const sourceTitles = await loadFactSourceTitles(episode.id, facts, episode.organizationId);
  const rewriteJobs = await loadRewriteJobs(episode.id, episode.organizationId);
  const rewritePhase = rewriteJobs
    ? rewritePhaseFor({
        rawText: episode.rawText,
        scriptLocked: episode.scriptLockedAt !== null,
        statuses: rewriteJobs.statuses,
      })
    : "blocked";
  const block = stageBlocks.rewrite;
  return (
    <StudioShell projectId={loaded.season.projectId} episode={episode} stagePath="/script">
      <ScriptColumn
        mode="rewrite"
        text={episode.script}
        revision={crypto.randomUUID()}
        episodeId={episode.id}
        rewritePhase={rewritePhase}
        recoverJobId={rewriteJobs?.recoverJobId ?? null}
        facts={facts}
        contradiction={null}
        sourceTitles={sourceTitles}
        scriptLocked={episode.scriptLockedAt !== null}
        scriptLockedAt={episode.scriptLockedAt}
        targetSeconds={episode.targetSeconds}
        beatsAccepted={episode.beatsAcceptedAt !== null}
        beats={beats}
      >
        {blocked ? (
          <BlockedRow
            reason={block.reason}
            href={`/episodes/${episode.id}${block.path}`}
            linkLabel={block.linkLabel}
          />
        ) : null}
      </ScriptColumn>
    </StudioShell>
  );
}
