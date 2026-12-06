import type { ReactNode } from "react";
import { ReloadEpisodeButton } from "../studio/ReloadEpisodeButton";
import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";
import { episodeDoneGaps, episodeReadyToFinish, type DoneShot } from "../../lib/shots/done";
import {
  clearSelectionLabel,
  filmCountLabel,
  filmEmptyCopy,
  filmsTitle,
  markDoneClosedCopy,
  markDoneLabel,
  markDoneMissingClipCopy,
  markDoneMissingSpeechCopy,
  mergeActionDisabledSuffix,
  mergeSelectedLabel,
  shotsReadyLabel,
  shotsTitle,
} from "../../lib/merge/surface";

export function markDoneDisabledReason(shots: readonly DoneShot[]): string {
  if (episodeReadyToFinish(shots)) return markDoneClosedCopy;
  const gaps = episodeDoneGaps(shots);
  const lines: string[] = [];
  if (gaps.shotsMissingClip.length > 0) lines.push(markDoneMissingClipCopy);
  if (gaps.linesMissingSpeech.length > 0) lines.push(markDoneMissingSpeechCopy);
  return lines.join(" ");
}

export function MergeExport({
  children,
  shots = [],
}: {
  children?: ReactNode;
  shots?: readonly DoneShot[];
}) {
  const selectedLabel = mergeSelectedLabel(0);
  const doneReason = markDoneDisabledReason(shots);
  return (
    <section data-merge-export className="flex flex-col gap-6">
      <section aria-labelledby="films-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h1 id="films-title" className="text-base font-bold text-text">
              {filmsTitle}
            </h1>
            <p className="text-sm text-text-muted tabular-nums">{filmCountLabel}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SecondaryButton
              type="button"
              data-action="mark-done"
              disabled
              aria-disabled="true"
              title={doneReason}
            >
              {markDoneLabel}
            </SecondaryButton>
            <p className="sr-only" data-mark-done-reason>
              {doneReason}
            </p>
            <ReloadEpisodeButton variant="header" />
          </div>
        </div>
        <div
          data-film-well
          className="flex min-h-[88px] items-center justify-center rounded-card border border-dashed border-border px-6 text-center text-sm text-text-muted"
        >
          {filmEmptyCopy}
        </div>
      </section>
      <section aria-labelledby="merge-shots-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 id="merge-shots-title" className="text-sm font-bold text-text">
              {shotsTitle}
            </h2>
            <p className="text-sm text-text-muted tabular-nums">{shotsReadyLabel}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SecondaryButton type="button" data-action="clear-selection">
              {clearSelectionLabel}
            </SecondaryButton>
            <PrimaryButton
              disabled
              aria-disabled="true"
              data-action="merge-selected"
              className="cursor-not-allowed"
            >
              {selectedLabel}
              <span className="sr-only">{mergeActionDisabledSuffix}</span>
            </PrimaryButton>
          </div>
        </div>
        <div data-shot-grid className="grid min-h-24 grid-cols-5 gap-3">
          {children ? <div className="col-span-5">{children}</div> : null}
        </div>
      </section>
    </section>
  );
}
