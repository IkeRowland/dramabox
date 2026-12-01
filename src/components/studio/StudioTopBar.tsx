import Link from "next/link";
import type { Job } from "../../lib/domain/job";
import { TasksDrawer } from "./TasksDrawer";

export function StudioTopBar({
  projectId,
  title,
  resolution,
  creditLine,
  jobs,
  jobsLoadFailed,
}: {
  projectId: string;
  title: string;
  resolution: string;
  creditLine: string;
  jobs: readonly Job[];
  jobsLoadFailed: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-zinc-200 px-6 py-3 dark:border-zinc-800">
      <Link href={`/projects/${projectId}`} className="text-sm font-medium">
        Project
      </Link>
      <p className="text-sm font-medium">{title}</p>
      <p className="text-sm">Text model Draft</p>
      <p className="text-sm">Image model Draft</p>
      <p className="text-sm">Video model Draft</p>
      <p className="text-sm">{resolution}</p>
      <TasksDrawer jobs={jobs} loadFailed={jobsLoadFailed} />
      <p className="text-sm">{creditLine}</p>
    </div>
  );
}
