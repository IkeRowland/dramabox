import { Suspense } from "react";
import { VideoProduction } from "../../../../../components/shots/VideoProduction";
import { BlockedRow } from "../../../../../components/studio/BlockedRow";
import { StudioShell } from "../../../../../components/studio/StudioShell";
import { stageBlocks } from "../../../../../components/studio/stage-blocks";
import { aspectRatioLabel } from "../../../../../lib/shots/production";
import { isStageBlocked } from "../../../../../lib/studio/frame";
import { createClient } from "../../../../../lib/supabase/server";
import { SuspendedAccount } from "../../../../../components/studio/SuspendedAccount";
import { EpisodeNotFound } from "../episode-not-found";
import { loadEpisode } from "../load-episode";

export default function ShotsPage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm">Loading episode…</p>}>
      <ShotsStage params={params} />
    </Suspense>
  );
}

async function ShotsStage({
  params,
}: {
  params: Promise<{ episodeId: string }>;
}) {
  const { episodeId } = await params;
  const loaded = await loadEpisode(episodeId);
  if (loaded === "suspended") return <SuspendedAccount />;
  if (!loaded) return <EpisodeNotFound />;

  const episode = loaded.episode;
  const supabase = await createClient();
  const project = await supabase
    .from("projects")
    .select("aspect_ratio")
    .eq("id", loaded.season.projectId)
    .eq("organization_id", episode.organizationId)
    .maybeSingle();
  const projectRow = project.data as { aspect_ratio?: unknown } | null;
  const aspectRatio = aspectRatioLabel(project.error ? null : projectRow?.aspect_ratio);
  const blocked = isStageBlocked("shots", {
    rawText: episode.rawText,
    scriptLockedAt: episode.scriptLockedAt,
    status: episode.status,
  });
  const block = episode.scriptLockedAt === null ? stageBlocks.storyboard : stageBlocks.video;
  return (
    <StudioShell projectId={loaded.season.projectId} episode={episode} stagePath="/shots">
      <VideoProduction aspectRatio={aspectRatio} resolution={episode.resolution}>
        {blocked ? (
          <BlockedRow
            reason={block.reason}
            href={`/episodes/${episode.id}${block.path}`}
            linkLabel={block.linkLabel}
          />
        ) : null}
      </VideoProduction>
    </StudioShell>
  );
}
