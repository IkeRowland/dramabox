import { grokPhaseLabel, type GrokStreamPhase } from "../../lib/grok/response-stream";

export function GrokStreamProgress({
  label,
  phase,
}: {
  label: string;
  phase: GrokStreamPhase | null;
}) {
  const detail = grokPhaseLabel(phase);
  return (
    <div className="flex w-full min-w-48 max-w-sm flex-col gap-1">
      {label.trim() !== "" ? <p className="text-sm text-text">{label}</p> : null}
      <div
        role="progressbar"
        aria-busy="true"
        aria-valuetext={detail}
        className="h-1.5 w-full overflow-hidden rounded-pill bg-raised-3"
      >
        <div className="h-full w-1/3 animate-pulse rounded-pill bg-accent" />
      </div>
      <p className="text-xs text-text-muted">{detail}</p>
    </div>
  );
}
