import { Suspense } from "react";
import { ScriptColumn } from "../../../../../components/script/ScriptColumn";
import { StudioShell } from "../../../../../components/studio/StudioShell";
import { rewritePhaseFor } from "../../../../../lib/jobs/quote";
import { resumeStaleProjectScriptJob } from "../../../../../lib/script/run-project-scripts";
import { SuspendedAccount } from "../../../../../components/studio/SuspendedAccount";
import { EpisodeNotFound } from "../episode-not-found";
import { loadEpisode, loadRewriteJobs } from "../load-episode";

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
  await resumeStaleProjectScriptJob({
    episodeId: episode.id,
    organizationId: episode.organizationId,
    projectId: loaded.season.projectId,
  });
  const rewriteJobs = await loadRewriteJobs(episode.id, episode.organizationId, loaded.season.projectId);
  const rewritePhase = rewriteJobs
    ? rewritePhaseFor({
        rawText: episode.rawText,
        scriptLocked: episode.scriptLockedAt !== null,
        statuses: rewriteJobs.statuses,
      })
    : "blocked";
  return (
    <StudioShell projectId={loaded.season.projectId} episode={episode} stagePath="/script">
      <ScriptColumn
        text={episode.script}
        revision={crypto.randomUUID()}
        episodeId={episode.id}
        rewritePhase={rewritePhase}
        recoverJobId={rewriteJobs?.recoverJobId ?? null}
        rewriteStartedAt={rewriteJobs?.runningStartedAt ?? null}
        rewriteCompleted={rewriteJobs?.runningCompleted ?? 0}
        rewriteTotal={rewriteJobs?.runningTotal ?? 1}
        scriptLocked={episode.scriptLockedAt !== null}
        scriptLockedAt={episode.scriptLockedAt}
      />
    </StudioShell>
  );
}
