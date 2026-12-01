import type { ReactNode } from "react";
import type { Episode } from "../../lib/domain/episode";
import type { StudioStagePath } from "./stage-blocks";
import { StudioRail } from "./StudioRail";
import { StudioTopBar } from "./StudioTopBar";

export function StudioShell({
  projectId,
  episode,
  stagePath,
  children,
}: {
  projectId: string;
  episode: Episode;
  stagePath: StudioStagePath;
  children: ReactNode;
}) {
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <StudioTopBar
        projectId={projectId}
        title={episode.title}
        resolution={episode.resolution}
      />
      <div className="flex flex-1 flex-col gap-6 px-6 py-6 md:flex-row">
        <StudioRail episodeId={episode.id} stagePath={stagePath} />
        <div className="flex min-w-0 flex-1 flex-col gap-4">{children}</div>
      </div>
    </main>
  );
}
