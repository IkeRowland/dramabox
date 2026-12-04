import type { ReactNode } from "react";
import { AddBridgeButton, DeleteBridgeButton } from "./BridgeControls";
import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";
import { TextField } from "../ui/TextField";
import {
  ShotAtmosphereField,
  ShotDescriptionField,
  ShotDurationField,
  ShotEditor,
  ShotEditorNotice,
  ShotVideoPromptField,
} from "./ShotEditor";
import {
  boundReferencesLabel,
  emptyField,
  filterCountLabel,
  earlierLockNotice,
  firstPictureLine,
  generateLabel,
  inspectorFooter,
  playerTimecode,
  referenceTrayLabel,
  shotDurationLabel,
  shotFields,
  shotLengthHelp,
  shotLengthLabel,
  shotNumberLabel,
  takesEmptyLabel,
  takesLabel,
  videoActionDisabledSuffix,
  videoActions,
  videoFilters,
  videoMetrics,
  videoPromptLabel,
  videoStatsLine,
  videoTitle,
  type ProductionShot,
} from "../../lib/shots/production";

const metricTone = {
  warning: "text-warning",
  success: "text-success",
  danger: "text-danger",
} as const;

const readOnlyFields = ["Shot type", "Camera angle", "Camera movement", "Screen direction"] as const;

function filterTone(label: string): string {
  if (label === "Failed") return "text-danger";
  if (label === "Missing video") return "text-warning";
  return "text-text";
}

function ReferenceChips({
  episodeId,
  references,
}: {
  episodeId: string;
  references: ProductionShot["references"];
}) {
  return (
    <>
      {references.map((item) => (
        <a
          key={`${item.id}-${item.name}`}
          href={`/episodes/${episodeId}/assets`}
          className="inline-flex h-7 items-center gap-1 rounded-pill bg-raised-3 px-2.5 text-xs text-text-muted"
        >
          <span>{item.name}</span>
          <span>Blocked</span>
        </a>
      ))}
    </>
  );
}

export function VideoProduction({
  aspectRatio,
  resolution,
  episodeId = "",
  shots = [],
  selectedShotId = "",
  rebuild = null,
  children,
}: {
  aspectRatio: string;
  resolution: string;
  episodeId?: string;
  shots?: readonly ProductionShot[];
  selectedShotId?: string;
  rebuild?: ReactNode;
  children?: ReactNode;
}) {
  const ordered = [...shots].sort((left, right) => left.number - right.number);
  const selected = ordered.find((shot) => shot.id === selectedShotId) ?? ordered[0] ?? null;
  const totalSeconds = ordered.reduce((sum, shot) => sum + shot.durationMs / 1000, 0);
  return (
    <section data-video-production className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-base font-bold text-text">{videoTitle}</h1>
          <p className="text-sm text-text-muted tabular-nums">
            {videoStatsLine(ordered.length, totalSeconds, aspectRatio)}
          </p>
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
          {videoActions.map((action) => {
            if (action.label === "Rebuild storyboard" && rebuild) {
              return <span key={action.label}>{rebuild}</span>;
            }
            if (action.primary) {
              return (
                <PrimaryButton
                  key={action.label}
                  disabled
                  aria-disabled="true"
                  className="cursor-not-allowed"
                >
                  {action.label}
                  <span className="sr-only">{videoActionDisabledSuffix}</span>
                </PrimaryButton>
              );
            }
            return (
              <SecondaryButton
                key={action.label}
                disabled
                aria-disabled="true"
                className="cursor-not-allowed"
              >
                {action.label}
                <span className="sr-only">{videoActionDisabledSuffix}</span>
              </SecondaryButton>
            );
          })}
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
            {ordered.length === 0 ? (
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
            ) : (
              ordered.map((shot, index) => {
                const active = selected?.id === shot.id;
                const next = ordered[index + 1];
                const placesDiffer =
                  typeof shot.placeName === "string" &&
                  shot.placeName !== "" &&
                  typeof next?.placeName === "string" &&
                  next.placeName !== "" &&
                  shot.placeName !== next.placeName;
                return (
                  <div key={shot.id}>
                    <div className="flex items-center gap-2 border-t border-border pr-3">
                      <a
                        href={`/episodes/${episodeId}/shots?shot=${shot.id}`}
                        data-shot-row={shot.id}
                        data-selected={active ? "true" : "false"}
                        className={`flex min-h-16 min-w-0 flex-1 items-center gap-2 px-3 ${active ? "outline outline-2 outline-accent" : ""}`}
                      >
                        <span className="flex h-10 w-[71px] shrink-0 items-center justify-center rounded-small bg-raised-2 font-mono text-xs text-text-faint">
                          {String(shot.number).padStart(2, "0")}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-text">{shotNumberLabel(shot.number)}</span>
                          <span className="block truncate text-xs text-text-faint">{firstPictureLine(shot.description)}</span>
                          {shot.earlierLock ? (
                            <span className="block truncate text-xs text-text-faint">{earlierLockNotice}</span>
                          ) : null}
                        </span>
                        <span className="font-mono text-xs text-text-muted">{shotDurationLabel(shot.durationMs)}</span>
                        <span className="text-xs text-text-muted">Draft</span>
                      </a>
                      {shot.coverage === "bridge" ? (
                        <DeleteBridgeButton episodeId={episodeId} shotId={shot.id} />
                      ) : null}
                    </div>
                    {placesDiffer ? <AddBridgeButton episodeId={episodeId} afterShotId={shot.id} /> : null}
                  </div>
                );
              })
            )}
          </div>
        </section>
        {selected ? (
          <ShotEditor
            key={JSON.stringify([
              selected.id,
              selected.description,
              selected.atmosphere,
              selected.videoPrompt ?? "",
              selected.durationMs,
            ])}
            shotId={selected.id}
            description={selected.description}
            atmosphere={selected.atmosphere}
            videoPrompt={selected.videoPrompt ?? ""}
            durationSeconds={selected.durationMs / 1000}
          >
            <div data-shot-detail className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto pr-1">
              {children ? <div className="shrink-0">{children}</div> : null}
              <ShotDescriptionField />
              <div>
                <p className="text-xs text-text-muted">Spoken lines</p>
                {selected.spokenLines.length === 0 ? (
                  <p className="text-sm text-text">{emptyField}</p>
                ) : (
                  selected.spokenLines.map((line) => (
                    <p key={line} className="text-sm text-text">
                      {line}
                    </p>
                  ))
                )}
              </div>
              <ShotAtmosphereField />
              {readOnlyFields.map((label) => (
                <div key={label}>
                  <p className="text-xs text-text-muted">{label}</p>
                  <p className="text-sm text-text">
                    {label === "Shot type"
                      ? shown(selected.shotType)
                      : label === "Camera angle"
                        ? shown(selected.cameraAngle)
                        : label === "Camera movement"
                          ? shown(selected.cameraMovement)
                          : emptyField}
                  </p>
                </div>
              ))}
              <ShotVideoPromptField />
              <ShotEditorNotice />
              <div>
                <p className="text-xs text-text-muted">{referenceTrayLabel}</p>
                <div data-reference-tray className="mt-2 flex min-h-10 flex-wrap gap-2">
                  <ReferenceChips episodeId={episodeId} references={selected.references} />
                </div>
              </div>
            </div>
            <aside
              aria-labelledby="shot-inspector-title"
              data-shot-inspector
              className="flex min-h-0 flex-col gap-4 overflow-y-auto rounded-card border border-border bg-raised p-4 max-[1099px]:col-start-2 max-[1099px]:row-start-2"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 id="shot-inspector-title" className="text-sm font-bold text-text">
                  {shotNumberLabel(selected.number)}
                </h2>
                <span className="font-mono text-xs text-text-muted">{shotDurationLabel(selected.durationMs)}</span>
              </div>
              <Player />
              <Takes />
              <div>
                <h3 className="text-xs text-text-muted">{boundReferencesLabel}</h3>
                <div data-bound-references className="mt-2 flex min-h-10 flex-wrap gap-2">
                  <ReferenceChips episodeId={episodeId} references={selected.references} />
                </div>
              </div>
              <ShotDurationField />
              <Generate resolution={resolution} />
            </aside>
          </ShotEditor>
        ) : (
          <>
            <div data-shot-detail className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto pr-1">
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
              <Player />
              <Takes />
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
              <Generate resolution={resolution} />
            </aside>
          </>
        )}
      </div>
    </section>
  );
}

function shown(value: string): string {
  return value.trim() === "" ? emptyField : value;
}

function Player() {
  return (
    <div className="relative flex aspect-video items-center justify-center rounded-control bg-media-well text-white">
      <PlayIcon />
      <span className="absolute bottom-2 left-3 font-mono text-xs">{playerTimecode}</span>
    </div>
  );
}

function Takes() {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs text-text-muted">{takesLabel}</h3>
        <span className="text-xs text-text-faint tabular-nums">0</span>
      </div>
      <p className="mt-2 text-sm text-text-muted">{takesEmptyLabel}</p>
    </div>
  );
}

function Generate({ resolution }: { resolution: string }) {
  return (
    <div className="mt-auto flex flex-col gap-2 pt-2">
      <p className="text-xs text-text-muted">{inspectorFooter(resolution)}</p>
      <PrimaryButton disabled aria-disabled="true" className="w-full cursor-not-allowed">
        {generateLabel}
        <span className="sr-only">{videoActionDisabledSuffix}</span>
      </PrimaryButton>
    </div>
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
