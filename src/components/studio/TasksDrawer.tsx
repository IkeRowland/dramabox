"use client";

import { useEffect, useState } from "react";
import type { Job, JobStatus } from "../../lib/domain/job";
import { emptyTasksCopy, jobStageLabel, jobStatusWord } from "../../lib/studio/frame";
import { IconButton } from "../ui/IconButton";
import { CloseIcon, TasksIcon } from "./icons";

function statusClass(status: JobStatus): string {
  if (status === "failed" || status === "blocked") return "text-danger";
  if (status === "succeeded") return "text-success";
  if (status === "running" || status === "recoverable") return "text-warning";
  return "text-text-muted";
}

export function TasksDrawer({
  jobs,
  loadFailed,
}: {
  jobs: readonly Job[];
  loadFailed: boolean;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="episode-tasks"
        onClick={() => setOpen((current) => !current)}
        className="inline-flex h-9 items-center gap-2 rounded-pill bg-raised-3 px-3 text-sm font-medium text-text hover:bg-raised-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <TasksIcon />
        Tasks
      </button>
      {open ? (
        <>
          <button
            type="button"
            aria-label="Close tasks"
            className="fixed inset-0 z-30 bg-scrim"
            onClick={() => setOpen(false)}
          />
          <aside
            id="episode-tasks"
            role="dialog"
            aria-label="Tasks"
            className="fixed top-0 right-0 z-40 flex h-screen w-[360px] flex-col border-l border-border bg-raised shadow-card"
          >
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-border px-4">
              <h2 className="text-sm font-bold tracking-[-0.02em] text-text">Tasks</h2>
              <IconButton aria-label="Close tasks" onClick={() => setOpen(false)}>
                <CloseIcon />
              </IconButton>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
              {loadFailed ? (
                <p className="py-3 text-sm text-text">Tasks could not be loaded.</p>
              ) : jobs.length === 0 ? (
                <p className="py-3 text-sm text-text-muted">{emptyTasksCopy}</p>
              ) : (
                <ul className="flex flex-col">
                  {jobs.map((job) => (
                    <li key={job.id} className="border-b border-border py-3 last:border-b-0">
                      <p className="text-sm font-medium text-text">{jobStageLabel(job.stage)}</p>
                      <p className={`text-sm ${statusClass(job.status)}`}>{jobStatusWord(job.status)}</p>
                      {job.failureReason !== null && job.failureReason.trim() !== "" ? (
                        <p className="text-sm text-text-muted">{job.failureReason}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        </>
      ) : null}
    </>
  );
}
