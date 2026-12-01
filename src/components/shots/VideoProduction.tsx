import type { ReactNode } from "react";
import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";
import { TextField } from "../ui/TextField";
import {
  boundReferencesLabel,
  emptyField,
  filterCountLabel,
  generateLabel,
  inspectorFooter,
  playerTimecode,
  referenceTrayLabel,
  shotFields,
  shotLengthHelp,
  shotLengthLabel,
  takesEmptyLabel,
  takesLabel,
  videoActionDisabledSuffix,
  videoActions,
  videoFilters,
  videoMetrics,
  videoPromptLabel,
  videoStatsLine,
  videoTitle,
} from "../../lib/shots/production";

const metricTone = {
  warning: "text-warning",
  success: "text-success",
  danger: "text-danger",
} as const;

function filterTone(label: string): string {
  if (label === "Failed") return "text-danger";
  if (label === "Missing video") return "text-warning";
  return "text-text";
}

export function VideoProduction({
  aspectRatio,
  resolution,
  children,
}: {
  aspectRatio: string;
  resolution: string;
  children?: ReactNode;
}) {
  return (
    <section data-video-production className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-base font-bold text-text">{videoTitle}</h1>
          <p className="text-sm text-text-muted tabular-nums">{videoStatsLine(aspectRatio)}</p>
          <div role="group" aria-label="Shot filters" className="flex flex-wrap gap-1">
            {videoFilters.map((filter) => (
              <span
                key={filter.label}
                className={`inline-flex h-7 items-center rounded-pill bg-raised-3 px-2.5 text-xs ${filterTone(filter.label)}`}
              >
                {filterCountLabel(filter.label, filter.count)}
              </span>
            ))}
          </div>
          <div role="group" aria-label="Shot metrics" className="flex flex-wrap gap-1">
            {videoMetrics.map((metric) => (
              <span
                key={metric.label}
                className={`inline-flex h-7 items-center rounded-pill bg-raised-3 px-2.5 text-xs ${metricTone[metric.tone]}`}
              >
                {filterCountLabel(metric.label, metric.count)}
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {videoActions.map((action) =>
            action.primary ? (
              <PrimaryButton
                key={action.label}
                disabled
                aria-disabled="true"
                className="cursor-not-allowed"
              >
                {action.label}
                <span className="sr-only">{videoActionDisabledSuffix}</span>
              </PrimaryButton>
            ) : (
              <SecondaryButton
                key={action.label}
                disabled
                aria-disabled="true"
                className="cursor-not-allowed"
              >
                {action.label}
                <span className="sr-only">{videoActionDisabledSuffix}</span>
              </SecondaryButton>
            ),
          )}
        </div>
      </div>
      <div
        data-video-columns
        className="grid min-h-0 flex-1 grid-cols-[300px_minmax(0,1fr)_320px] gap-3 max-[1099px]:grid-cols-[300px_minmax(0,1fr)]"
      >
        <section
          aria-labelledby="shot-list-title"
          data-shot-list
          className="flex min-h-0 flex-col overflow-hidden rounded-card border border-border bg-raised max-[1099px]:row-span-2"
        >
          <h2 id="shot-list-title" className="shrink-0 px-3 py-2 text-sm font-bold text-text">
            Shots
          </h2>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div data-empty-shot-row className="flex h-16 items-center gap-2 border-t border-border px-3">
              <span className="flex h-10 w-[71px] shrink-0 items-center justify-center rounded-small bg-raised-2 font-mono text-xs text-text-faint">
                {emptyField}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-text-muted">{emptyField}</span>
                <span className="block truncate text-xs text-text-faint">{emptyField}</span>
              </span>
              <span className="font-mono text-xs text-text-muted">{emptyField}</span>
              <span className="text-xs text-text-muted">{emptyField}</span>
            </div>
          </div>
        </section>
        <div
          data-shot-detail
          className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto pr-1"
        >
          {children ? <div className="shrink-0">{children}</div> : null}
          {shotFields.map((label) => (
            <div key={label}>
              <p className="text-xs text-text-muted">{label}</p>
              <p className="text-sm text-text">{emptyField}</p>
            </div>
          ))}
          <div>
            <p className="text-xs text-text-muted">{videoPromptLabel}</p>
            <div className="mt-2 min-h-40 rounded-card border border-border bg-soft p-4 text-sm text-text">
              {emptyField}
            </div>
          </div>
          <div>
            <p className="text-xs text-text-muted">{referenceTrayLabel}</p>
            <div data-reference-tray className="mt-2 flex min-h-10 flex-wrap gap-2" />
          </div>
        </div>
        <aside
          aria-labelledby="shot-inspector-title"
          data-shot-inspector
          className="flex min-h-0 flex-col gap-4 overflow-y-auto rounded-card border border-border bg-raised p-4 max-[1099px]:col-start-2 max-[1099px]:row-start-2"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 id="shot-inspector-title" className="text-sm font-bold text-text">
              Shot {emptyField}
            </h2>
            <span className="font-mono text-xs text-text-muted">{emptyField}</span>
          </div>
          <div className="relative flex aspect-video items-center justify-center rounded-control bg-media-well text-white">
            <PlayIcon />
            <span className="absolute bottom-2 left-3 font-mono text-xs">{playerTimecode}</span>
          </div>
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs text-text-muted">{takesLabel}</h3>
              <span className="text-xs text-text-faint tabular-nums">0</span>
            </div>
            <p className="mt-2 text-sm text-text-muted">{takesEmptyLabel}</p>
          </div>
          <div>
            <h3 className="text-xs text-text-muted">{boundReferencesLabel}</h3>
            <div data-bound-references className="mt-2 flex min-h-10 flex-wrap gap-2" />
          </div>
          <div className="flex flex-col gap-1">
            <TextField
              id="shot-length"
              label={shotLengthLabel}
              disabled
              readOnly
              placeholder={emptyField}
              aria-describedby="shot-length-help"
            />
            <p id="shot-length-help" className="text-xs text-text-muted">
              {shotLengthHelp}
            </p>
          </div>
          <div className="mt-auto flex flex-col gap-2 pt-2">
            <p className="text-xs text-text-muted">{inspectorFooter(resolution)}</p>
            <PrimaryButton disabled aria-disabled="true" className="w-full cursor-not-allowed">
              {generateLabel}
              <span className="sr-only">{videoActionDisabledSuffix}</span>
            </PrimaryButton>
          </div>
        </aside>
      </div>
    </section>
  );
}

function PlayIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <circle cx="14" cy="14" r="12" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12 9.5v9l7-4.5-7-4.5Z" fill="currentColor" />
    </svg>
  );
}
