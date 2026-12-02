import { Suspense } from "react";
import { ScriptColumn } from "../../../../../components/script/ScriptColumn";
import { StudioShell } from "../../../../../components/studio/StudioShell";
import { SuspendedAccount } from "../../../../../components/studio/SuspendedAccount";
import { EpisodeNotFound } from "../episode-not-found";
import { loadEpisode } from "../load-episode";

export default function RawPage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm">Loading episode…</p>}>
      <RawStage params={params} />
    </Suspense>
  );
}

async function RawStage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  const { episodeId } = await params;
  const loaded = await loadEpisode(episodeId);
  if (loaded === "suspended") return <SuspendedAccount />;
  if (!loaded) return <EpisodeNotFound />;

  return (
    <StudioShell projectId={loaded.season.projectId} episode={loaded.episode} stagePath="/raw">
      <ScriptColumn
        mode="raw"
        text={loaded.episode.rawText}
        revision={crypto.randomUUID()}
        episodeId={loaded.episode.id}
      />
    </StudioShell>
  );
}
