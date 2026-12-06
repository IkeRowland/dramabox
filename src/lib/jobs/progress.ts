import type { JobStage } from "../domain/job";
import { scriptGrokTimeoutMs } from "../grok/client";

const textMs = 60_000;
const imageMs = 90_000;
const clipMs = 60_000;
const mergeMs = 120_000;
const visibleCap = 95;

export function expectedGenerationMs(stage: JobStage): number {
  if (stage === "rewrite") return scriptGrokTimeoutMs;
  if (stage === "sheet" || stage === "still") return imageMs;
  if (stage === "video" || stage === "motion" || stage === "voice") return clipMs;
  if (stage === "merge") return mergeMs;
  return textMs;
}

export type GenerationWait = {
  percent: number;
  remainingLabel: string;
};

export function generationWait(input: {
  startedAt: string;
  nowMs: number;
  expectedMs: number;
  completed?: number;
  total?: number;
}): GenerationWait {
  const started = Date.parse(input.startedAt);
  const expected = input.expectedMs > 0 ? input.expectedMs : textMs;
  const elapsed = Number.isFinite(started) ? Math.max(0, input.nowMs - started) : 0;
  const total = input.total !== undefined && input.total > 0 ? Math.trunc(input.total) : 1;
  const completed = Math.min(total, Math.max(0, Math.trunc(input.completed ?? 0)));
  const step = expected / total;
  const intoStep = Math.min(step, Math.max(0, elapsed - completed * step));
  const timeRemaining = Math.max(0, expected - elapsed);
  const stepsRemaining = Math.max(0, (total - completed) * step - intoStep);
  const remaining = Math.min(timeRemaining, stepsRemaining);
  const percent = Math.min(visibleCap, Math.max(0, Math.round((1 - remaining / expected) * 100)));
  return { percent, remainingLabel: remainingLabel(remaining) };
}

function remainingLabel(ms: number): string {
  if (ms < 1000) return "Finishing up";
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 60) {
    return seconds === 1 ? "About 1 second left" : `About ${seconds} seconds left`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (rest === 0) {
    return minutes === 1 ? "About 1 minute left" : `About ${minutes} minutes left`;
  }
  const minuteWord = minutes === 1 ? "1 minute" : `${minutes} minutes`;
  const secondWord = rest === 1 ? "1 second" : `${rest} seconds`;
  return `About ${minuteWord} ${secondWord} left`;
}
