import Link from "next/link";
import type { StudioStagePath } from "./stage-blocks";

const railStages: Array<{ label: string; path: StudioStagePath }> = [
  { label: "Raw content", path: "/raw" },
  { label: "AI rewrite", path: "/script" },
  { label: "Asset production", path: "/assets" },
  { label: "Video production", path: "/shots" },
  { label: "Merge and export", path: "/merge" },
];

export function StudioRail({
  episodeId,
  stagePath,
}: {
  episodeId: string;
  stagePath: StudioStagePath;
}) {
  return (
    <nav aria-label="Studio stages" className="md:w-56">
      <ol className="flex flex-col gap-2">
        {railStages.map((stage) => {
          const current = stage.path === stagePath;
          return (
            <li key={stage.path}>
              <Link
                href={`/episodes/${episodeId}${stage.path}`}
                aria-current={current ? "page" : undefined}
                className={current ? "text-sm font-semibold underline" : "text-sm"}
              >
                {stage.label}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
