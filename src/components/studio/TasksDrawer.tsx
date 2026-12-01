"use client";

import { useState } from "react";
import type { Job } from "../../lib/domain/job";

export function TasksDrawer({
  jobs,
  loadFailed,
}: {
  jobs: readonly Job[];
  loadFailed: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="text-sm font-medium"
      >
        Tasks
      </button>
      {open ? (
        <div className="absolute left-0 z-10 mt-2 min-w-48 border border-zinc-200 bg-background p-3 dark:border-zinc-800">
          {loadFailed ? (
            <p className="text-sm">Tasks could not be loaded.</p>
          ) : jobs.length === 0 ? (
            <p className="text-sm">No tasks yet.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {jobs.map((job) => (
                <li key={job.id} className="text-sm">
                  <p>{job.stage}</p>
                  <p>{job.status}</p>
                  {job.failureReason !== null ? <p>{job.failureReason}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
