"use client";

import { useSyncExternalStore } from "react";
import { generationWait } from "../../lib/jobs/progress";

export function GenerationProgress({
  startedAt,
  expectedMs,
  completed,
  total,
  label,
}: {
  startedAt?: string | null;
  expectedMs: number;
  completed?: number;
  total?: number;
  label?: string;
}) {
  const now = useNow();
  const knownStart = startedAt && startedAt.trim() !== "" ? startedAt : "";
  const start = knownStart !== "" ? knownStart : new Date(now === 0 ? 0 : now).toISOString();
  const wait = generationWait({
    startedAt: start,
    nowMs: now === 0 ? Date.parse(start) : now,
    expectedMs,
    completed,
    total,
  });
  return (
    <div className="flex w-full min-w-48 max-w-sm flex-col gap-1">
      {label ? <p className="text-sm text-text">{label}</p> : null}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={wait.percent}
        aria-valuetext={wait.remainingLabel}
        className="h-1.5 w-full overflow-hidden rounded-pill bg-raised-3"
      >
        <div className="h-full rounded-pill bg-accent transition-[width] duration-500" style={{ width: `${wait.percent}%` }} />
      </div>
      <p className="text-xs text-text-muted tabular-nums">{wait.remainingLabel}</p>
    </div>
  );
}

let clock = 0;
const listeners = new Set<() => void>();
let timer: number | null = null;

function readClock(): number {
  return clock;
}

function subscribeClock(listener: () => void): () => void {
  listeners.add(listener);
  if (timer === null) {
    timer = window.setInterval(() => {
      clock = Date.now();
      for (const item of listeners) item();
    }, 1000);
    queueMicrotask(() => {
      clock = Date.now();
      for (const item of listeners) item();
    });
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== null) {
      window.clearInterval(timer);
      timer = null;
      clock = 0;
    }
  };
}

function useNow(): number {
  return useSyncExternalStore(subscribeClock, readClock, () => 0);
}
