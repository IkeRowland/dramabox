import { JobRefresh } from "../studio/JobRefresh";
import { writingEpisodeLabel, type ProjectScriptJobState } from "../../lib/script/project-script-job";
import { ContinueWritingButton } from "./ContinueWritingButton";
import { GrokStreamProgress } from "../jobs/GrokStreamProgress";

export function ProjectScriptProgress({
  projectId,
  job,
}: {
  projectId: string;
  job: {
    id: string;
    status: string;
    failureReason: string | null;
    createdAt: string | null;
    state: ProjectScriptJobState;
  } | null;
}) {
  if (!job) return null;
  if (job.status === "queued" || job.status === "running") {
    return (
      <div className="flex flex-col gap-2">
        <GrokStreamProgress label={writingEpisodeLabel(job.state)} phase={job.state.grok} />
        <JobRefresh />
      </div>
    );
  }
  if (job.status !== "failed") return null;
  return (
    <div className="flex flex-col items-start gap-3">
      {job.failureReason ? (
        <p role="alert" className="text-sm text-danger">
          {job.failureReason}
        </p>
      ) : null}
      <ContinueWritingButton projectId={projectId} jobId={job.id} />
    </div>
  );
}
