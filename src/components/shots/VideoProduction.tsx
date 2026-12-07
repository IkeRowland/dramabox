"use client";

import { useEffect, useId, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AddBridgeButton, DeleteBridgeButton } from "./BridgeControls";
import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";
import { TextField } from "../ui/TextField";
import { saveShotReference } from "../../app/(studio)/episodes/[episodeId]/shots/ref-actions";
import { api } from "../../lib/api";
import { rawAutosaveDelayMs } from "../../lib/script/column";
import {
  planVideoBatch,
  runningJobsLine,
  runVideoBatch,
  videoBatchAtCap,
  videoBatchBillLine,
  videoBatchCountLine,
  videoBatchSeconds,
  videoBatchSecondsLabel,
  videoBatchTitle,
  videoBatchTrimLine,
  videoCapRefusal,
  videoBatchEligible,
} from "../../lib/shots/batch";
import { isCoverageReason } from "../../lib/shots/coverage";
import { policyBlockMessage } from "../../lib/shots/policy";
import { isEyelineReason } from "../../lib/shots/direction";
import { decideShotMotion } from "../../lib/shots/decide-motion";
import { decideShotStill } from "../../lib/shots/decide-still";
import { ShotPlayer } from "../player/ShotPlayer";
import { motionTestConfirmCopy, shotCanMotionTest } from "../../lib/shots/motion";
import { makeShotVideoMain } from "../../lib/shots/make-video-main";
import { overrideShotCoverage } from "../../lib/shots/override-coverage";
import { overrideShotDirection } from "../../lib/shots/override-direction";
import { shotCanGenerateStill, stillConfirmCopy } from "../../lib/shots/still";
import {
  fullShotConfirmCopy,
  generateAgainFromFailedTake,
  shotCanGenerateFullShot,
  takeFailureReasons,
} from "../../lib/shots/video";
import { boundAssetChip, trayChipLabel, type FrameChoice, type ShotRefKind } from "../../lib/shots/refs";
import { isReferenceStateReason } from "../../lib/shots/scene-state";
import {
  ShotAtmosphereField,
  ShotDescriptionField,
  ShotDurationField,
  ShotDirectionFields,
  ShotEditor,
  ShotEditorNotice,
  ShotVideoPromptField,
} from "./ShotEditor";
import {
  batchVideosEnabled,
  boundReferencesLabel,
  emptyField,
  filterCountLabel,
  earlierLockNotice,
  firstPictureLine,
  generateAgainLabel,
  generateLabel,
  inspectorFooter,
  playerTimecode,
  referenceTrayLabel,
  referenceCountLabel,
  screenDirectionLine,
  type ProductionTrayRef,
  shotDurationLabel,
  shotFields,
  shotLengthHelp,
  shotLengthLabel,
  shotNumberLabel,
  shotsForVideoFilter,
  takesEmptyLabel,
  takesLabel,
  videoActionDisabledSuffix,
  videoActions,
  videoFilters,
  videoMetrics,
  videoModelLabel,
  videoPromptLabel,
  retryShotIds,
  videoStatsLine,
  videoTitle,
  type ProductionShot,
  type VideoFilterId,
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
      {references.map((item) => {
        const stateBlocked = item.blocked === true || isReferenceStateReason(item.blockReason);
        const chip = boundAssetChip({
          episodeId,
          name: item.name,
          fileId: stateBlocked ? null : item.fileId,
        });
        if (!chip.blocked) {
          return (
            <span
              key={`${item.id}-${item.name}`}
              className="inline-flex h-7 items-center rounded-pill bg-raised-3 px-2.5 text-xs text-text"
            >
              {chip.name}
            </span>
          );
        }
        return (
          <a
            key={`${item.id}-${item.name}`}
            href={chip.href}
            className="inline-flex h-7 items-center gap-1 rounded-pill bg-raised-3 px-2.5 text-xs text-text-muted"
          >
            <span>{chip.name}</span>
            <span>{chip.word}</span>
            {item.blockReason ? <span className="max-w-60 truncate">{item.blockReason}</span> : null}
          </a>
        );
      })}
    </>
  );
}

function extraRefs(tray: readonly ProductionTrayRef[] | undefined): ProductionTrayRef[] {
  return (tray ?? []).filter((item) => item.kind === "image" || item.kind === "video" || item.kind === "audio");
}

function frameRef(tray: readonly ProductionTrayRef[] | undefined, kind: "first_frame" | "last_frame"): ProductionTrayRef | undefined {
  return (tray ?? []).find((item) => item.kind === kind);
}

export function VideoProduction({
  aspectRatio,
  resolution,
  episodeId = "",
  projectId = "",
  frameChoices = [],
  shots = [],
  selectedShotId = "",
  rebuild = null,
  initialFilter = "all",
  runningJobs = 0,
  concurrencyCap = 0,
  children,
}: {
  aspectRatio: string;
  resolution: string;
  episodeId?: string;
  projectId?: string;
  frameChoices?: readonly FrameChoice[];
  shots?: readonly ProductionShot[];
  selectedShotId?: string;
  rebuild?: ReactNode;
  initialFilter?: VideoFilterId;
  runningJobs?: number;
  concurrencyCap?: number;
  children?: ReactNode;
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<VideoFilterId>(initialFilter);
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchMessage, setBatchMessage] = useState("");
  const [batchPending, setBatchPending] = useState(false);
  const [policyReasons, setPolicyReasons] = useState<Record<string, string>>({});
  const ordered = [...shots].sort((left, right) => left.number - right.number);
  const batchReady = batchVideosEnabled(ordered);
  const batchIds = planVideoBatch(ordered, runningJobs, concurrencyCap);
  const eligibleCount = videoBatchEligible(ordered).length;
  const secondsLabel = videoBatchSecondsLabel(videoBatchSeconds(ordered, runningJobs, concurrencyCap));
  const shownResolution = resolution.trim() === "" ? emptyField : resolution.trim();
  const visible = shotsForVideoFilter(ordered, filter);

  function closeBatch() {
    if (batchPending) return;
    setBatchOpen(false);
    setBatchMessage("");
  }

  async function confirmBatch() {
    if (batchPending || videoBatchAtCap(runningJobs, concurrencyCap) || batchIds.length === 0) return;
    setBatchPending(true);
    setBatchMessage("");
    const result = await runVideoBatch(batchIds, async (id) => {
      try {
        const body = await api<{ jobId: string }>(`/api/shots/${id}/video`, {
          method: "POST",
          body: JSON.stringify({ confirm: true }),
        });
        return { ok: true, jobId: body.jobId };
      } catch (caught) {
        const blocked = policyBlockMessage(caught);
        if (blocked) {
          setPolicyReasons((current) => ({ ...current, [id]: blocked }));
        }
        return { ok: false, message: blocked ?? thrownMessage(caught) ?? "Check the text and try again." };
      }
    });
    setBatchPending(false);
    if (result.refusal) {
      setBatchMessage(result.refusal);
      if (result.started.length > 0) router.refresh();
      return;
    }
    setBatchOpen(false);
    router.refresh();
  }

  const selected = ordered.find((shot) => shot.id === selectedShotId) ?? ordered[0] ?? null;
  const totalSeconds = ordered.reduce((sum, shot) => sum + shot.durationMs / 1000, 0);
  const filters = videoFilters(ordered);
  const metrics = videoMetrics(ordered);
  return (
    <section data-video-production className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-base font-bold text-text">{videoTitle}</h1>
          <p className="text-sm text-text-muted tabular-nums">
            {videoStatsLine(ordered.length, totalSeconds, aspectRatio)}
          </p>
          <div role="group" aria-label="Shot filters" className="flex flex-wrap gap-1">
            {filters.map((item) => (
              <button
                key={item.id}
                type="button"
                data-shot-filter={item.id}
                aria-pressed={filter === item.id}
                onClick={() => setFilter(item.id)}
                className={`inline-flex h-7 items-center rounded-pill bg-raised-3 px-2.5 text-xs ${filterTone(item.label)}`}
              >
                {filterCountLabel(item.label, item.count)}
              </button>
            ))}
          </div>
          <div role="group" aria-label="Shot metrics" className="flex flex-wrap gap-1">
            {metrics.map((metric) => (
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
            if (action.label === "Batch videos" && batchReady) {
              return (
                <PrimaryButton key={action.label} type="button" onClick={() => setBatchOpen(true)}>
                  {action.label}
                </PrimaryButton>
              );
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
      {batchOpen ? (
        <VideoBatchDialog
          startCount={batchIds.length}
          eligibleCount={eligibleCount}
          secondsLabel={secondsLabel}
          resolution={shownResolution}
          running={runningJobs}
          cap={concurrencyCap}
          pending={batchPending}
          message={batchMessage}
          onDismiss={closeBatch}
          onConfirm={() => {
            void confirmBatch();
          }}
        />
      ) : null}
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
            {visible.length === 0 ? (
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
              visible.map((shot, index) => {
                const active = selected?.id === shot.id;
                const failureLine = shownFailure(shot, policyReasons);
                const next = visible[index + 1];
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
                        <span className="shrink-0 text-xs text-text-muted">{referenceCountLabel(shownReferenceCount(shot))}</span>
                        <span className="shrink-0 text-right text-xs text-text">
                          {shot.blockReason ? (
                            <span className="block max-w-40 truncate">{shot.blockReason}</span>
                          ) : null}
                          {failureLine ? (
                            <span className="block max-w-40 truncate" data-shot-failure={shot.id}>
                              {failureLine}
                            </span>
                          ) : null}
                          {shot.coverageOverride ? (
                            <span className="block text-text-muted">Coverage override</span>
                          ) : null}
                          {shot.hasVideoFile ? (
                            <span className="block text-text-muted">Done</span>
                          ) : shot.directionOverride ? (
                            <span className="block text-text-muted">Direction override</span>
                          ) : shot.blockReason || shot.coverageOverride ? null : (
                            <span className="block text-text-muted">Draft</span>
                          )}
                        </span>
                      </a>
                      {isCoverageReason(shot.blockReason) ? (
                        <>
                          <a
                            href={`/episodes/${episodeId}/shots?shot=${shot.id}#description`}
                            className="shrink-0 text-xs text-accent"
                          >
                            Fix the open
                          </a>
                          <a href={`/episodes/${episodeId}/shots?shot=${shot.id}#shot-type`} className="sr-only">
                            Fix the open
                          </a>
                        </>
                      ) : shot.blockReason && !isReferenceStateReason(shot.blockReason) ? (
                        <a
                          href={`/episodes/${episodeId}/shots?shot=${shot.id}#direction`}
                          className="shrink-0 text-xs text-accent"
                        >
                          Fix direction
                        </a>
                      ) : null}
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
              selected.cameraSide ?? "",
              selected.soundCue ?? "",
              selected.shotType,
              selected.cameraAngle,
              selected.performers ?? [],
            ])}
            shotId={selected.id}
            description={selected.description}
            atmosphere={selected.atmosphere}
            videoPrompt={selected.videoPrompt ?? ""}
            durationSeconds={selected.durationMs / 1000}
            cameraSide={selected.cameraSide ?? null}
            soundCue={selected.soundCue ?? ""}
            performers={selected.performers ?? []}
          >
            <div data-shot-detail className="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto pr-1">
              {children ? <div className="shrink-0">{children}</div> : null}
              {shownFailure(selected, policyReasons) ? (
                <p className="text-sm text-danger" data-shot-failure-detail={selected.id}>
                  {shownFailure(selected, policyReasons)}
                </p>
              ) : null}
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
                          : shown(screenDirectionLine(selected.performers))}
                  </p>
                </div>
              ))}
              <ShotVideoPromptField />
              <ShotEditorNotice />
              <div>
                <p className="text-xs text-text-muted">{referenceTrayLabel}</p>
                <div data-reference-tray className="mt-2 flex min-h-10 flex-wrap gap-2">
                  <ReferenceChips episodeId={episodeId} references={selected.references} />
                  <TrayChips episodeId={episodeId} refs={extraRefs(selected.tray)} />
                </div>
                {episodeId !== "" ? (
                  <ExtraReferenceForm
                    shotId={selected.id}
                    episodeId={episodeId}
                    projectId={projectId}
                    choices={frameChoices}
                  />
                ) : null}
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
              <Player src={selected.videoSrc ?? null} />
              <Takes
                shotId={selected.id}
                take={selected.stillTake ?? null}
                motion={selected.motionTake ?? null}
                videos={selected.videoTakes ?? []}
              />
              <div>
                <h3 className="text-xs text-text-muted">{boundReferencesLabel}</h3>
                <div data-bound-references className="mt-2 flex min-h-10 flex-wrap gap-2">
                  <ReferenceChips episodeId={episodeId} references={selected.references} />
                </div>
              </div>
              {episodeId !== "" ? (
                <>
                  <FrameChooser
                    label="First frame"
                    kind="first_frame"
                    shotId={selected.id}
                    episodeId={episodeId}
                    projectId={projectId}
                    projectAspect={aspectRatio}
                    choices={frameChoices}
                    current={frameRef(selected.tray, "first_frame")}
                  />
                  <FrameChooser
                    label="Last frame"
                    kind="last_frame"
                    shotId={selected.id}
                    episodeId={episodeId}
                    projectId={projectId}
                    projectAspect={aspectRatio}
                    choices={frameChoices}
                    current={frameRef(selected.tray, "last_frame")}
                  />
                </>
              ) : null}
              <CoverageFields shotId={selected.id} shotType={selected.shotType} cameraAngle={selected.cameraAngle} />
              <div id="direction">
                <ShotDirectionFields />
                {isEyelineReason(selected.blockReason) && !selected.directionOverride ? (
                  <DirectionOverrideButton shotId={selected.id} />
                ) : null}
                {isCoverageReason(selected.blockReason) && !selected.coverageOverride ? (
                  <CoverageOverrideButton shotId={selected.id} />
                ) : null}
              </div>
              <ShotDurationField />
              <Generate
                resolution={resolution}
                shot={selected}
                onPolicy={(shotId, message) => {
                  setPolicyReasons((current) => ({ ...current, [shotId]: message }));
                }}
              />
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
              <Player src={null} />
              <Takes shotId="" take={null} motion={null} videos={[]} />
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
              <Generate resolution={resolution} shot={null} />
            </aside>
          </>
        )}
      </div>
    </section>
  );
}

function TrayChips({ episodeId, refs }: { episodeId: string; refs: readonly ProductionTrayRef[] }) {
  return (
    <>
      {refs.map((item) => {
        const label = trayChipLabel(item.kind);
        if (!item.blocked) {
          return (
            <span
              key={item.id}
              className="inline-flex h-7 items-center rounded-pill bg-raised-3 px-2.5 text-xs text-text"
            >
              {label}
            </span>
          );
        }
        return (
          <a
            key={item.id}
            href={`/episodes/${episodeId}/assets`}
            title={item.blockReason ?? undefined}
            className="inline-flex h-7 max-w-full items-center gap-1 rounded-pill bg-raised-3 px-2.5 text-xs text-text-muted"
          >
            <span>{label}</span>
            <span>Blocked</span>
            {item.blockReason ? <span className="max-w-60 truncate">{item.blockReason}</span> : null}
          </a>
        );
      })}
    </>
  );
}

const fieldClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 text-sm font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

function FrameChooser({
  label,
  kind,
  shotId,
  episodeId,
  projectId,
  projectAspect,
  choices,
  current,
}: {
  label: string;
  kind: "first_frame" | "last_frame";
  shotId: string;
  episodeId: string;
  projectId: string;
  projectAspect: string;
  choices: readonly FrameChoice[];
  current?: ProductionTrayRef;
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const aspectDefault = projectAspect === "16:9" || projectAspect === "9:16" ? projectAspect : "";
  return (
    <form
      data-frame-chooser={kind}
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(async () => {
          const result = await saveShotReference(formData);
          if (result.error) {
            setMessage(result.error);
            return;
          }
          setMessage("");
          router.refresh();
        });
      }}
    >
      <p className="text-xs text-text-muted">{label}</p>
      {current?.blocked ? (
        <a
          href={`/episodes/${episodeId}/assets`}
          className="inline-flex h-7 items-center gap-1 self-start rounded-pill bg-raised-3 px-2.5 text-xs text-text-muted"
        >
          <span>{label}</span>
          <span>Blocked</span>
        </a>
      ) : null}
      <input type="hidden" name="shotId" value={shotId} />
      <input type="hidden" name="episodeId" value={episodeId} />
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="kind" value={kind} />
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Approved still
        <select
          name="assetFileId"
          aria-label={label}
          defaultValue={current?.assetFileId ?? ""}
          className={fieldClass}
        >
          <option value="">Choose an approved still</option>
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choice.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Upload
        <input name="file" type="file" accept="image/jpeg,image/png,image/webp" aria-label={`${label} upload`} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Aspect ratio
        <select name="aspectRatio" aria-label={`${label} aspect ratio`} defaultValue={aspectDefault} className={fieldClass}>
          <option value="">Aspect ratio</option>
          <option value="16:9">16:9</option>
          <option value="9:16">9:16</option>
        </select>
      </label>
      <SecondaryButton type="submit" disabled={pending}>
        Save frame
      </SecondaryButton>
      {message !== "" ? <p className="text-xs text-danger">{message}</p> : null}
    </form>
  );
}

function ExtraReferenceForm({
  shotId,
  episodeId,
  projectId,
  choices,
}: {
  shotId: string;
  episodeId: string;
  projectId: string;
  choices: readonly FrameChoice[];
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [kind, setKind] = useState<ShotRefKind>("image");
  const [pending, startTransition] = useTransition();
  return (
    <form
      data-extra-reference
      className="mt-3 flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const formData = new FormData(event.currentTarget);
        startTransition(async () => {
          const result = await saveShotReference(formData);
          if (result.error) {
            setMessage(result.error);
            return;
          }
          setMessage("");
          router.refresh();
        });
      }}
    >
      <p className="text-xs text-text-muted">Extra reference</p>
      <input type="hidden" name="shotId" value={shotId} />
      <input type="hidden" name="episodeId" value={episodeId} />
      <input type="hidden" name="projectId" value={projectId} />
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Kind
        <select
          name="kind"
          aria-label="Extra reference kind"
          value={kind}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "image" || next === "video" || next === "audio") setKind(next);
          }}
          className={fieldClass}
        >
          <option value="image">Image</option>
          <option value="video">Video</option>
          <option value="audio">Audio</option>
        </select>
      </label>
      {kind === "image" ? (
        <label className="flex flex-col gap-1 text-xs text-text-muted">
          Approved still
          <select name="assetFileId" aria-label="Extra image" defaultValue="" className={fieldClass}>
            <option value="">Choose an approved still</option>
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Upload
        <input
          name="file"
          type="file"
          accept={kind === "video" ? "video/mp4,video/webm" : kind === "audio" ? "audio/*" : "image/jpeg,image/png,image/webp"}
          aria-label="Extra reference upload"
        />
      </label>
      <SecondaryButton type="submit" disabled={pending}>
        Add reference
      </SecondaryButton>
      {message !== "" ? <p className="text-xs text-danger">{message}</p> : null}
    </form>
  );
}

function CoverageFields({
  shotId,
  shotType,
  cameraAngle,
}: {
  shotId: string;
  shotType: string;
  cameraAngle: string;
}) {
  const router = useRouter();
  const [type, setType] = useState(shotType);
  const [angle, setAngle] = useState(cameraAngle);
  const [savedType, setSavedType] = useState(shotType);
  const [savedAngle, setSavedAngle] = useState(cameraAngle);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (type === savedType) return;
    const snapshot = type;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          await api<{ shotId: string }>(`/api/shots/${shotId}`, {
            method: "PUT",
            body: JSON.stringify({ shotType: snapshot }),
          });
          setSavedType(snapshot);
          setMessage("");
          router.refresh();
        } catch {
          setMessage("Check the text and try again.");
        }
      })();
    }, rawAutosaveDelayMs);
    return () => window.clearTimeout(timer);
  }, [router, savedType, shotId, type]);

  useEffect(() => {
    if (angle === savedAngle) return;
    const snapshot = angle;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          await api<{ shotId: string }>(`/api/shots/${shotId}`, {
            method: "PUT",
            body: JSON.stringify({ cameraAngle: snapshot }),
          });
          setSavedAngle(snapshot);
          setMessage("");
          router.refresh();
        } catch {
          setMessage("Check the text and try again.");
        }
      })();
    }, rawAutosaveDelayMs);
    return () => window.clearTimeout(timer);
  }, [angle, router, savedAngle, shotId]);

  return (
    <div className="flex flex-col gap-4">
      <TextField id="shot-type" label="Shot type" value={type} onChange={(event) => setType(event.target.value)} />
      <TextField
        id="camera-angle"
        label="Camera angle"
        value={angle}
        onChange={(event) => setAngle(event.target.value)}
      />
      {message !== "" ? <p className="text-xs text-danger">{message}</p> : null}
    </div>
  );
}

function CoverageOverrideButton({ shotId }: { shotId: string }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-1">
      <SecondaryButton
        disabled={pending}
        onClick={() => {
          startTransition(async () => {
            const result = await overrideShotCoverage(shotId);
            if (result.error) {
              setMessage(result.error);
              return;
            }
            setMessage("");
            router.refresh();
          });
        }}
      >
        Override coverage
      </SecondaryButton>
      {message !== "" ? <p className="text-xs text-danger">{message}</p> : null}
    </div>
  );
}

function DirectionOverrideButton({ shotId }: { shotId: string }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-1">
      <SecondaryButton
        disabled={pending}
        onClick={() => {
          startTransition(async () => {
            const result = await overrideShotDirection(shotId);
            if (result.error) {
              setMessage(result.error);
              return;
            }
            setMessage("");
            router.refresh();
          });
        }}
      >
        Override direction
      </SecondaryButton>
      {message !== "" ? <p className="text-xs text-danger">{message}</p> : null}
    </div>
  );
}

function shown(value: string): string {
  return value.trim() === "" ? emptyField : value;
}

function shownReferenceCount(shot: ProductionShot): number {
  if (typeof shot.referenceCount === "number" && Number.isFinite(shot.referenceCount)) {
    return Math.max(0, Math.trunc(shot.referenceCount));
  }
  return shot.references.length;
}

function Player({ src }: { src: string | null }) {
  if (src) return <ShotPlayer src={src} />;
  return (
    <div className="relative flex aspect-video items-center justify-center rounded-control bg-media-well text-white">
      <PlayIcon />
      <span className="absolute bottom-2 left-3 font-mono text-xs">{playerTimecode}</span>
    </div>
  );
}

function Takes({
  shotId,
  take,
  motion,
  videos,
}: {
  shotId: string;
  take: { id: string; approved: boolean } | null;
  motion: { id: string; approved: boolean } | null;
  videos: readonly { id: string; main: boolean; failureReason: string | null }[];
}) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const count = (take ? 1 : 0) + (motion ? 1 : 0) + videos.length;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs text-text-muted">{takesLabel}</h3>
        <span className="text-xs text-text-faint tabular-nums">{String(count)}</span>
      </div>
      {count === 0 ? <p className="mt-2 text-sm text-text-muted">{takesEmptyLabel}</p> : null}
      {take ? (
        <div className="mt-2 flex flex-col gap-2">
          <p className="text-sm text-text">{take.approved ? "Approved still" : "Still"}</p>
          <div className="flex gap-2">
            <SecondaryButton
              type="button"
              disabled={pending || shotId === ""}
              onClick={() => {
                startTransition(async () => {
                  const result = await decideShotStill(shotId, take.id, false);
                  if (result.error) {
                    setMessage(result.error);
                    return;
                  }
                  setMessage("");
                  router.refresh();
                });
              }}
            >
              Reject
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={pending || shotId === "" || take.approved}
              onClick={() => {
                startTransition(async () => {
                  const result = await decideShotStill(shotId, take.id, true);
                  if (result.error) {
                    setMessage(result.error);
                    return;
                  }
                  setMessage("");
                  router.refresh();
                });
              }}
            >
              Approve
            </PrimaryButton>
          </div>
        </div>
      ) : null}
      {motion ? (
        <div className="mt-2 flex flex-col gap-2" data-motion-take={motion.id}>
          <p className="text-sm text-text">{motion.approved ? "Accepted motion" : "Motion test"}</p>
          <div className="flex gap-2">
            <SecondaryButton
              type="button"
              disabled={pending || shotId === ""}
              onClick={() => {
                startTransition(async () => {
                  const result = await decideShotMotion(shotId, motion.id, false);
                  if (result.error) {
                    setMessage(result.error);
                    return;
                  }
                  setMessage("");
                  router.refresh();
                });
              }}
            >
              Reject
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={pending || shotId === "" || motion.approved}
              onClick={() => {
                startTransition(async () => {
                  const result = await decideShotMotion(shotId, motion.id, true);
                  if (result.error) {
                    setMessage(result.error);
                    return;
                  }
                  setMessage("");
                  router.refresh();
                });
              }}
            >
              Accept
            </PrimaryButton>
          </div>
        </div>
      ) : null}
      {videos.map((video) => (
        <div key={video.id} className="mt-2 flex flex-col gap-2" data-video-take={video.id}>
          {video.failureReason ? (
            <p className="text-sm text-danger">{video.failureReason}</p>
          ) : (
            <p className="text-sm text-text">{video.main ? "Main" : "Video"}</p>
          )}
          {video.failureReason === null && !video.main ? (
            <SecondaryButton
              type="button"
              disabled={pending || shotId === ""}
              onClick={() => {
                startTransition(async () => {
                  const result = await makeShotVideoMain(shotId, video.id);
                  if (result.error) {
                    setMessage(result.error);
                    return;
                  }
                  setMessage("");
                  router.refresh();
                });
              }}
            >
              Make main
            </SecondaryButton>
          ) : null}
          {video.failureReason === null ? (
            <div className="flex flex-wrap gap-2">
              {takeFailureReasons.map((reason) => (
                <SecondaryButton
                  key={reason}
                  type="button"
                  disabled={pending || shotId === ""}
                  onClick={() => {
                    startTransition(async () => {
                      try {
                        await api<{ takeId: string }>(`/api/shots/${shotId}/takes/${video.id}/fail`, {
                          method: "POST",
                          body: JSON.stringify({ reason }),
                        });
                        setMessage("");
                        router.refresh();
                      } catch (caught) {
                        setMessage(thrownMessage(caught) ?? "Check the text and try again.");
                      }
                    });
                  }}
                >
                  {reason}
                </SecondaryButton>
              ))}
            </div>
          ) : null}
        </div>
      ))}
      {message !== "" ? <p className="text-xs text-danger">{message}</p> : null}
    </div>
  );
}

function shownFailure(
  shot: ProductionShot,
  policyReasons: Readonly<Record<string, string>>,
): string | null {
  const live = policyReasons[shot.id]?.trim() ?? "";
  if (live !== "") return live;
  const stored = shot.clipFailureReason?.trim() ?? "";
  return stored === "" ? null : stored;
}

function thrownMessage(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "error" in error) {
    const body = (error as { error?: { message?: unknown } }).error;
    if (body && typeof body.message === "string" && body.message.trim() !== "") return body.message;
  }
  return null;
}

function Generate({
  resolution,
  shot,
  onPolicy,
}: {
  resolution: string;
  shot: ProductionShot | null;
  onPolicy?: (shotId: string, message: string) => void;
}) {
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const fullShot = shot !== null && shotCanGenerateFullShot(shot);
  const stillShot =
    shot !== null &&
    !fullShot &&
    shot.status !== "still_approved" &&
    shot.status !== "motion_accepted" &&
    shot.status !== "picture_ready" &&
    shotCanGenerateStill(shot);
  const enabled = fullShot || stillShot;
  const confirmCopy = fullShot ? fullShotConfirmCopy : stillConfirmCopy;

  async function confirmGenerate() {
    if (!shot || pending || !enabled) return;
    setPending(true);
    setMessage("");
    try {
      await api<{ jobId: string }>(fullShot ? `/api/shots/${shot.id}/video` : `/api/shots/${shot.id}/still`, {
        method: "POST",
        body: JSON.stringify({ confirm: true }),
      });
      setOpen(false);
      router.refresh();
    } catch (caught) {
      const blocked = policyBlockMessage(caught);
      if (blocked && shot) onPolicy?.(shot.id, blocked);
      setMessage(blocked ?? thrownMessage(caught) ?? "Check the text and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-auto flex flex-col gap-2 pt-2">
      <p className="text-xs text-text-muted">{inspectorFooter(resolution)}</p>
      {enabled ? (
        <PrimaryButton
          type="button"
          className="w-full"
          data-full-shot={fullShot ? "ready" : "blocked"}
          onClick={() => setOpen(true)}
        >
          {generateLabel}
        </PrimaryButton>
      ) : (
        <PrimaryButton disabled aria-disabled="true" className="w-full cursor-not-allowed" data-full-shot="blocked">
          {generateLabel}
          <span className="sr-only">{videoActionDisabledSuffix}</span>
        </PrimaryButton>
      )}
      {open ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
          onMouseDown={() => {
            if (!pending) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-labelledby={titleId}
            className="flex w-[440px] max-w-full flex-col gap-5 rounded-dialog border border-border bg-raised p-6 shadow-card md:w-[520px]"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 id={titleId} className="text-base font-bold tracking-[-0.02em] text-text">
              {generateLabel}
            </h2>
            <p className="text-[13px] text-text-muted">{confirmCopy}</p>
            {message !== "" ? <p className="text-xs text-danger">{message}</p> : null}
            <div className="flex justify-end gap-2">
              <SecondaryButton
                type="button"
                disabled={pending}
                onClick={() => {
                  setOpen(false);
                }}
              >
                Cancel
              </SecondaryButton>
              <PrimaryButton type="button" disabled={pending} onClick={() => void confirmGenerate()}>
                {generateLabel}
              </PrimaryButton>
            </div>
          </div>
        </div>
      ) : null}
      {shot !== null && (retryShotIds([shot]).includes(shot.id) || generateAgainFromFailedTake(shot)) ? (
        <GenerateAgain
          shotId={shot.id}
          stillTakeId={shot.stillTake?.approved ? shot.stillTake.id : ""}
          onPolicy={(message) => onPolicy?.(shot.id, message)}
        />
      ) : null}
      <MotionTest shot={shot} />
    </div>
  );
}

function GenerateAgain({
  shotId,
  stillTakeId,
  onPolicy,
}: {
  shotId: string;
  stillTakeId: string;
  onPolicy?: (message: string) => void;
}) {
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);

  async function confirmAgain() {
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      await api<{ jobId: string }>(`/api/shots/${shotId}/video`, {
        method: "POST",
        body: JSON.stringify({ confirm: true }),
      });
      setOpen(false);
      router.refresh();
    } catch (caught) {
      const blocked = policyBlockMessage(caught);
      if (blocked) onPolicy?.(blocked);
      setMessage(blocked ?? thrownMessage(caught) ?? "Check the text and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <SecondaryButton
        type="button"
        className="w-full"
        data-generate-again-still={stillTakeId}
        onClick={() => setOpen(true)}
      >
        {generateAgainLabel}
      </SecondaryButton>
      {open ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
          onMouseDown={() => {
            if (!pending) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-labelledby={titleId}
            className="flex w-[440px] max-w-full flex-col gap-5 rounded-dialog border border-border bg-raised p-6 shadow-card md:w-[520px]"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 id={titleId} className="text-base font-bold tracking-[-0.02em] text-text">
              {generateAgainLabel}
            </h2>
            <p className="text-[13px] text-text-muted">{fullShotConfirmCopy}</p>
            {message !== "" ? <p className="text-xs text-danger">{message}</p> : null}
            <div className="flex justify-end gap-2">
              <SecondaryButton
                type="button"
                disabled={pending}
                onClick={() => {
                  setOpen(false);
                }}
              >
                Cancel
              </SecondaryButton>
              <PrimaryButton type="button" disabled={pending} onClick={() => void confirmAgain()}>
                {generateAgainLabel}
              </PrimaryButton>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function MotionTest({ shot }: { shot: ProductionShot | null }) {
  const router = useRouter();
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const enabled = shot !== null && shotCanMotionTest(shot);

  async function confirmMotion() {
    if (!shot || pending || !enabled) return;
    setPending(true);
    setMessage("");
    try {
      await api<{ jobId: string }>(`/api/shots/${shot.id}/motion`, {
        method: "POST",
        body: JSON.stringify({ confirm: true }),
      });
      setOpen(false);
      router.refresh();
    } catch (caught) {
      setMessage(thrownMessage(caught) ?? "Check the text and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {enabled ? (
        <SecondaryButton type="button" className="w-full" data-motion-test="ready" onClick={() => setOpen(true)}>
          Motion test
        </SecondaryButton>
      ) : (
        <SecondaryButton disabled aria-disabled="true" className="w-full cursor-not-allowed" data-motion-test="blocked">
          Motion test
          <span className="sr-only">{videoActionDisabledSuffix}</span>
        </SecondaryButton>
      )}
      {open ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
          onMouseDown={() => {
            if (!pending) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-labelledby={titleId}
            className="flex w-[440px] max-w-full flex-col gap-5 rounded-dialog border border-border bg-raised p-6 shadow-card md:w-[520px]"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 id={titleId} className="text-base font-bold tracking-[-0.02em] text-text">
              Motion test
            </h2>
            <p className="text-[13px] text-text-muted">{motionTestConfirmCopy}</p>
            {message !== "" ? <p className="text-xs text-danger">{message}</p> : null}
            <div className="flex justify-end gap-2">
              <SecondaryButton
                type="button"
                disabled={pending}
                onClick={() => {
                  setOpen(false);
                }}
              >
                Cancel
              </SecondaryButton>
              <PrimaryButton type="button" disabled={pending} onClick={() => void confirmMotion()}>
                Motion test
              </PrimaryButton>
            </div>
          </div>
        </div>
      ) : null}
    </>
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

export function VideoBatchDialog({
  startCount,
  eligibleCount,
  secondsLabel,
  resolution,
  running,
  cap,
  pending,
  message,
  onDismiss,
  onConfirm,
}: {
  startCount: number;
  eligibleCount: number;
  secondsLabel: string;
  resolution: string;
  running: number;
  cap: number;
  pending: boolean;
  message: string;
  onDismiss: () => void;
  onConfirm: () => void;
}) {
  const titleId = useId();
  const atCap = videoBatchAtCap(running, cap);
  const countLine = atCap
    ? videoCapRefusal
    : startCount < eligibleCount
      ? videoBatchTrimLine(startCount, eligibleCount)
      : videoBatchCountLine(startCount);
  const confirmDisabled = pending || atCap || startCount < 1;
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
      onMouseDown={() => {
        if (!pending) onDismiss();
      }}
    >
      <div
        role="dialog"
        aria-labelledby={titleId}
        className="flex w-[440px] max-w-full flex-col gap-5 rounded-dialog border border-border bg-raised p-6 shadow-card md:w-[520px]"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id={titleId} className="text-base font-bold tracking-[-0.02em] text-text">
          {videoBatchTitle}
        </h2>
        <p className="text-sm text-text">{countLine}</p>
        <p className="text-sm text-text">{secondsLabel}</p>
        <p className="text-sm text-text">{videoModelLabel}</p>
        <p className="text-sm text-text">{resolution}</p>
        <p className="text-sm text-text">{runningJobsLine(running, cap)}</p>
        <p className="text-sm text-text">{videoBatchBillLine}</p>
        {message !== "" ? <p className="text-xs text-danger">{message}</p> : null}
        <div className="flex justify-end gap-2">
          <SecondaryButton type="button" disabled={pending} onClick={onDismiss}>
            Cancel
          </SecondaryButton>
          <PrimaryButton
            type="button"
            disabled={confirmDisabled}
            aria-disabled={confirmDisabled ? "true" : undefined}
            onClick={onConfirm}
          >
            {videoBatchTitle}
          </PrimaryButton>
        </div>
      </div>
    </div>
  );
}
