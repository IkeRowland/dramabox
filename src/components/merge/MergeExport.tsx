"use client";

import { useActionState, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { saveEpisodeMix, type MixSaveState } from "../../app/(studio)/episodes/[episodeId]/merge/mix-actions";
import { api } from "../../lib/api";
import type { LineDelivery } from "../../lib/domain/shot";
import type { DoneShot } from "../../lib/shots/done";
import {
  addTitleLabel,
  attachBedLabel,
  captionDownloadPath,
  captionsTitle,
  clearSelectionLabel,
  downloadCaptionsLabel,
  downloadFilmLabel,
  effectsBedLabel,
  filmCountText,
  filmDownloadPath,
  filmEmptyCopy,
  filmPlayPath,
  filmsTitle,
  markDoneLabel,
  undoDoneLabel,
  matchedLoudnessLabel,
  matchedPictureLabel,
  mergeActionDisabledSuffix,
  musicBedLabel,
  mergeConfirmCopy,
  mergeDurationLabel,
  mergeSelectedLabel,
  mergeStartFailedCopy,
  playFilmLabel,
  retryMergeLabel,
  roomBedLabel,
  roomNoneLabel,
  saveCaptionLabel,
  saveTitleLabel,
  selectEligibleLabel,
  shotNumberCode,
  shotsReadyText,
  shotsTitle,
  titleEndLabel,
  titlePlacementLabel,
  titleStartLabel,
  titleTextLabel,
} from "../../lib/merge/surface";
import { mergeSpeechBlock } from "../../lib/shots/done";
import { FilmPlayer } from "../player/FilmPlayer";
import { ReloadEpisodeButton } from "../studio/ReloadEpisodeButton";
import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";

export type MergeCardModel = {
  id: string;
  number: number;
  description: string;
  durationMs: number;
  eligible: boolean;
  thumbUrl: string | null;
};

export type MergeFilmModel = {
  id: string;
  posterUrl: string | null;
  durationMs: number;
  succeeded: boolean;
  playable: boolean;
  failureReason: string | null;
  shotIds: string[];
};

export type MergeTitleModel = {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  placement: "top" | "middle" | "bottom";
};

export type MergeCaptionModel = {
  lineId: string;
  shotNumber: number;
  delivery: LineDelivery;
  text: string;
  placement: "top" | "middle" | "bottom";
};

const fieldClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 text-sm text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

const placements = ["top", "middle", "bottom"] as const;

function deliveryLabel(delivery: LineDelivery): string {
  if (delivery === "vo") return "Voice-over";
  if (delivery === "os") return "Off-screen";
  if (delivery === "phone") return "Phone";
  return "On camera";
}

function PlacementSelect({
  id,
  value,
  onChange,
  name,
}: {
  id: string;
  value: "top" | "middle" | "bottom";
  onChange: (value: "top" | "middle" | "bottom") => void;
  name: string;
}) {
  return (
    <select
      id={id}
      name={name}
      value={value}
      data-placement={name}
      onChange={(event) => {
        const next = event.target.value;
        if (next === "top" || next === "middle" || next === "bottom") onChange(next);
      }}
      className={fieldClass}
    >
      {placements.map((placement) => (
        <option key={placement} value={placement}>
          {placement}
        </option>
      ))}
    </select>
  );
}

function TitleForm({ episodeId }: { episodeId?: string }) {
  const router = useRouter();
  const textId = useId();
  const startId = useId();
  const endId = useId();
  const placementId = useId();
  const [text, setText] = useState("");
  const [startMs, setStartMs] = useState("0");
  const [endMs, setEndMs] = useState("2000");
  const [placement, setPlacement] = useState<"top" | "middle" | "bottom">("bottom");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function saveTitle() {
    if (pending || !episodeId) return;
    setPending(true);
    setMessage(null);
    try {
      await api<{ id: string }>(`/api/episodes/${episodeId}/titles`, {
        method: "POST",
        body: JSON.stringify({
          text,
          startMs: Number(startMs),
          endMs: Number(endMs),
          placement,
        }),
      });
      setText("");
      router.refresh();
    } catch (error) {
      setMessage(messageFor(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-3 sm:grid-cols-4">
      <div className="flex flex-col gap-1">
        <label htmlFor={textId} className="text-sm font-medium text-text">
          {titleTextLabel}
        </label>
        <input
          id={textId}
          name="text"
          data-title-text
          value={text}
          onChange={(event) => setText(event.target.value)}
          className={fieldClass}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={startId} className="text-sm font-medium text-text">
          {titleStartLabel}
        </label>
        <input
          id={startId}
          name="start"
          data-title-start
          type="number"
          min={0}
          step={1}
          value={startMs}
          onChange={(event) => setStartMs(event.target.value)}
          className={fieldClass}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={endId} className="text-sm font-medium text-text">
          {titleEndLabel}
        </label>
        <input
          id={endId}
          name="end"
          data-title-end
          type="number"
          min={0}
          step={1}
          value={endMs}
          onChange={(event) => setEndMs(event.target.value)}
          className={fieldClass}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={placementId} className="text-sm font-medium text-text">
          {titlePlacementLabel}
        </label>
        <PlacementSelect id={placementId} name="title" value={placement} onChange={setPlacement} />
      </div>
      {message ? (
        <p role="alert" data-title-error className="text-sm text-danger sm:col-span-4">
          {message}
        </p>
      ) : null}
      <div className="sm:col-span-4">
        <SecondaryButton type="button" data-action="save-title" disabled={!episodeId || pending} onClick={() => void saveTitle()}>
          {saveTitleLabel}
        </SecondaryButton>
      </div>
    </div>
  );
}

function CaptionForm({ episodeId, caption }: { episodeId?: string; caption: MergeCaptionModel }) {
  const router = useRouter();
  const textId = useId();
  const placementId = useId();
  const [text, setText] = useState(caption.text);
  const [placement, setPlacement] = useState(caption.placement);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function saveCaption() {
    if (pending || !episodeId) return;
    setPending(true);
    setMessage(null);
    try {
      await api<{ saved: boolean }>(`/api/episodes/${episodeId}/captions`, {
        method: "POST",
        body: JSON.stringify({ lineId: caption.lineId, text, placement }),
      });
      router.refresh();
    } catch (error) {
      setMessage(messageFor(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <div data-caption-line={caption.lineId} className="grid gap-3 sm:grid-cols-[auto_1fr_10rem_auto] sm:items-end">
      <p className="text-sm text-text-muted">
        {shotNumberCode(caption.shotNumber)} · {deliveryLabel(caption.delivery)}
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor={textId} className="text-sm font-medium text-text">
          {titleTextLabel}
        </label>
        <input
          id={textId}
          name="text"
          data-caption-text
          value={text}
          onChange={(event) => setText(event.target.value)}
          className={fieldClass}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={placementId} className="text-sm font-medium text-text">
          {titlePlacementLabel}
        </label>
        <PlacementSelect id={placementId} name="caption" value={placement} onChange={setPlacement} />
      </div>
      <SecondaryButton type="button" data-action="save-caption" disabled={!episodeId || pending} onClick={() => void saveCaption()}>
        {saveCaptionLabel}
      </SecondaryButton>
      {message ? (
        <p role="alert" className="text-sm text-danger sm:col-span-4">
          {message}
        </p>
      ) : null}
    </div>
  );
}

export function markDoneDisabledReason(shots: readonly DoneShot[]): string | null {
  return mergeSpeechBlock(shots);
}

function messageFor(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "error" in error &&
    typeof error.error === "object" &&
    error.error !== null &&
    "message" in error.error &&
    typeof error.error.message === "string" &&
    error.error.message.trim() !== ""
  ) {
    return error.error.message;
  }
  return mergeStartFailedCopy;
}

const mixInitial: MixSaveState = { error: null, saved: false };

function MixBedForm({
  label,
  slot,
  episodeId,
  projectId,
  state,
  action,
  pending,
}: {
  label: string;
  slot: "music" | "effects" | "room";
  episodeId?: string;
  projectId?: string;
  state: MixSaveState;
  action: (payload: FormData) => void;
  pending: boolean;
}) {
  const inputId = useId();
  const canSave = Boolean(episodeId && projectId);
  return (
    <form action={action} data-mix-slot={slot} className="flex min-w-40 flex-col gap-2">
      <label htmlFor={inputId} className="text-sm font-medium text-text">
        {label}
      </label>
      <input id={inputId} name="file" type="file" accept="audio/*" required disabled={!canSave || pending} className="text-sm text-text" />
      <input type="hidden" name="episodeId" value={episodeId ?? ""} />
      <input type="hidden" name="projectId" value={projectId ?? ""} />
      <input type="hidden" name="slot" value={slot} />
      {state.error ? (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      ) : null}
      <SecondaryButton type="submit" disabled={!canSave || pending}>
        {attachBedLabel}
      </SecondaryButton>
    </form>
  );
}

function FrameIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6 text-text-faint" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

export function MergeExport({
  children,
  shots = [],
  cards = [],
  films = [],
  titles = [],
  captions = [],
  episodeId,
  projectId,
  roomAttached = false,
  episodeStatus = "draft",
}: {
  children?: ReactNode;
  shots?: readonly DoneShot[];
  cards?: readonly MergeCardModel[];
  films?: readonly MergeFilmModel[];
  titles?: readonly MergeTitleModel[];
  captions?: readonly MergeCaptionModel[];
  episodeId?: string;
  projectId?: string;
  roomAttached?: boolean;
  episodeStatus?: "draft" | "locked" | "done";
}) {
  const router = useRouter();
  const titleId = useId();
  const pendingRef = useRef(false);
  const refreshedBeds = useRef(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [donePending, setDonePending] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [musicState, musicAction, musicPending] = useActionState(saveEpisodeMix, mixInitial);
  const [effectsState, effectsAction, effectsPending] = useActionState(saveEpisodeMix, mixInitial);
  const [roomState, roomAction, roomPending] = useActionState(saveEpisodeMix, mixInitial);
  const eligibleIds = cards.filter((card) => card.eligible).map((card) => card.id);
  const selectedCount = selected.length;
  const selectedLabel = mergeSelectedLabel(selectedCount);
  const mergeDisabled = selectedCount === 0 || pending;
  const doneReason = markDoneDisabledReason(shots);
  const doneDisabled = doneReason !== null || donePending;
  const doneLabel = episodeStatus === "done" ? undoDoneLabel : markDoneLabel;

  useEffect(() => {
    const saved = musicState.saved || effectsState.saved || roomState.saved;
    if (!saved || refreshedBeds.current) return;
    refreshedBeds.current = true;
    router.refresh();
  }, [effectsState.saved, musicState.saved, roomState.saved, router]);

  useEffect(() => {
    if (!confirmOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !pendingRef.current) {
        event.preventDefault();
        setConfirmOpen(false);
        setMessage(null);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [confirmOpen]);

  function toggle(id: string) {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  async function postDone() {
    if (donePending || doneReason !== null || !episodeId) return;
    setDonePending(true);
    setDoneMessage(null);
    try {
      await api<{ status: "draft" | "locked" | "done" }>(`/api/episodes/${episodeId}/done`, {
        method: "POST",
        body: JSON.stringify({ done: episodeStatus !== "done" }),
      });
      router.refresh();
    } catch (error) {
      setDoneMessage(messageFor(error));
    } finally {
      setDonePending(false);
    }
  }

  async function postMerge(shotIds: readonly string[]) {
    if (pendingRef.current || !episodeId || shotIds.length === 0) return;
    pendingRef.current = true;
    setPending(true);
    setMessage(null);
    try {
      await api<{ jobId: string }>(`/api/episodes/${episodeId}/merge`, {
        method: "POST",
        body: JSON.stringify({ confirm: true, shotIds }),
      });
      setConfirmOpen(false);
      setSelected([]);
      router.refresh();
    } catch (error) {
      setMessage(messageFor(error));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }

  return (
    <section data-merge-export className="flex flex-col gap-6">
      <section aria-labelledby="films-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h1 id="films-title" className="text-base font-bold text-text">
              {filmsTitle}
            </h1>
            <p className="text-sm text-text-muted tabular-nums">{filmCountText(films.length)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SecondaryButton
              type="button"
              data-action="mark-done"
              disabled={doneDisabled}
              aria-disabled={doneDisabled ? "true" : undefined}
              title={doneReason ?? undefined}
              onClick={() => void postDone()}
            >
              {doneLabel}
            </SecondaryButton>
            {doneReason ? (
              <p className="sr-only" data-mark-done-reason>
                {doneReason}
              </p>
            ) : null}
            {doneMessage ? (
              <p role="alert" data-mark-done-error className="text-sm text-danger">
                {doneMessage}
              </p>
            ) : null}
            <ReloadEpisodeButton variant="header" />
          </div>
        </div>
        {films.length === 0 ? (
          <div
            data-film-well
            className="flex min-h-[88px] items-center justify-center rounded-card border border-dashed border-border px-6 text-center text-sm text-text-muted"
          >
            {filmEmptyCopy}
          </div>
        ) : (
          <ul data-film-list className="flex flex-col gap-3">
            {films.map((film) => {
              const canPlay = film.playable && Boolean(episodeId);
              return (
                <li
                  key={film.id}
                  data-film-row={film.id}
                  data-film-status={film.succeeded ? "succeeded" : "failed"}
                  className="rounded-card bg-raised px-3 py-3"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="relative h-14 w-24 overflow-hidden rounded-[10px] bg-media-well">
                      {film.posterUrl ? (
                        <img alt="" src={film.posterUrl} className="size-full object-cover" />
                      ) : null}
                    </div>
                    <p className="text-sm text-text tabular-nums">{mergeDurationLabel(film.durationMs)}</p>
                    {film.succeeded ? (
                      <>
                        <p className="text-sm text-text">{matchedPictureLabel}</p>
                        <p className="text-sm text-text">{matchedLoudnessLabel}</p>
                      </>
                    ) : null}
                    <SecondaryButton
                      type="button"
                      data-action="play-film"
                      disabled={!canPlay}
                      onClick={() => setPlayingId((current) => (current === film.id ? null : film.id))}
                    >
                      {playFilmLabel}
                    </SecondaryButton>
                    {canPlay && episodeId ? (
                      <a
                        href={filmDownloadPath(episodeId, film.id)}
                        data-action="download-film"
                        className="inline-flex h-9 items-center justify-center rounded-pill bg-raised-3 px-4 text-sm font-medium text-text hover:bg-raised-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        {downloadFilmLabel}
                      </a>
                    ) : (
                      <SecondaryButton type="button" data-action="download-film" disabled>
                        {downloadFilmLabel}
                      </SecondaryButton>
                    )}
                    {canPlay && episodeId ? (
                      <a
                        href={captionDownloadPath(episodeId, film.id)}
                        data-action="download-captions"
                        className="inline-flex h-9 items-center justify-center rounded-pill bg-raised-3 px-4 text-sm font-medium text-text hover:bg-raised-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        {downloadCaptionsLabel}
                      </a>
                    ) : null}
                    {!film.succeeded && film.shotIds.length > 0 ? (
                      <SecondaryButton
                        type="button"
                        data-action="retry-merge"
                        disabled={pending}
                        onClick={() => void postMerge(film.shotIds)}
                      >
                        {retryMergeLabel}
                      </SecondaryButton>
                    ) : null}
                  </div>
                  {!film.succeeded && film.failureReason ? (
                    <p className="mt-2 text-sm text-text" data-film-failure>
                      {film.failureReason}
                    </p>
                  ) : null}
                  {playingId === film.id && canPlay && episodeId ? (
                    <div className="mt-3 max-w-xl">
                      <FilmPlayer src={filmPlayPath(episodeId, film.id)} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section aria-labelledby="merge-shots-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 id="merge-shots-title" className="text-sm font-bold text-text">
              {shotsTitle}
            </h2>
            <p className="text-sm text-text-muted tabular-nums">
              {shotsReadyText(eligibleIds.length, cards.length)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SecondaryButton
              type="button"
              data-action="select-eligible"
              disabled={eligibleIds.length === 0}
              onClick={() => setSelected(eligibleIds)}
            >
              {selectEligibleLabel}
            </SecondaryButton>
            <SecondaryButton type="button" data-action="clear-selection" onClick={() => setSelected([])}>
              {clearSelectionLabel}
            </SecondaryButton>
            <PrimaryButton
              disabled={mergeDisabled}
              aria-disabled={mergeDisabled ? "true" : undefined}
              data-action="merge-selected"
              className={selectedCount === 0 ? "cursor-not-allowed" : undefined}
              onClick={() => {
                setMessage(null);
                setConfirmOpen(true);
              }}
            >
              {selectedLabel}
              {selectedCount === 0 ? <span className="sr-only">{mergeActionDisabledSuffix}</span> : null}
            </PrimaryButton>
          </div>
        </div>
        {message && !confirmOpen ? (
          <p role="alert" className="text-sm text-danger">
            {message}
          </p>
        ) : null}
        <div data-mix-beds className="flex flex-wrap gap-6">
          <MixBedForm
            label={musicBedLabel}
            slot="music"
            episodeId={episodeId}
            projectId={projectId}
            state={musicState}
            action={musicAction}
            pending={musicPending}
          />
          <MixBedForm
            label={effectsBedLabel}
            slot="effects"
            episodeId={episodeId}
            projectId={projectId}
            state={effectsState}
            action={effectsAction}
            pending={effectsPending}
          />
          <div className="flex flex-col gap-2">
            <MixBedForm
              label={roomBedLabel}
              slot="room"
              episodeId={episodeId}
              projectId={projectId}
              state={roomState}
              action={roomAction}
              pending={roomPending}
            />
            {roomAttached ? null : (
              <p data-room-none className="text-sm text-text-muted">
                {roomNoneLabel}
              </p>
            )}
          </div>
        </div>
        <div data-add-title className="flex flex-col gap-3">
          <h3 className="text-sm font-bold text-text">{addTitleLabel}</h3>
          <TitleForm episodeId={episodeId} />
          {titles.length > 0 ? (
            <ul className="flex flex-col gap-1">
              {titles.map((title) => (
                <li key={title.id} data-title-row={title.id} className="text-sm text-text">
                  {title.text} · {title.startMs}–{title.endMs} ms · {title.placement}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <div data-captions className="flex flex-col gap-3">
          <h3 className="text-sm font-bold text-text">{captionsTitle}</h3>
          {captions.map((caption) => (
            <CaptionForm key={`${caption.lineId}:${caption.text}:${caption.placement}`} episodeId={episodeId} caption={caption} />
          ))}
        </div>
        <div data-shot-grid className="grid min-h-24 grid-cols-5 gap-3">
          {cards.map((card) => {
            const checked = selected.includes(card.id);
            return (
              <button
                key={card.id}
                type="button"
                data-shot-card={card.id}
                data-eligible={card.eligible ? "true" : "false"}
                disabled={!card.eligible}
                aria-pressed={card.eligible ? checked : undefined}
                onClick={() => toggle(card.id)}
                className={`flex min-w-0 flex-col gap-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                  card.eligible ? "" : "cursor-not-allowed opacity-60"
                }`}
              >
                <span
                  className={`relative block aspect-video overflow-hidden rounded-[10px] bg-media-well ${
                    checked ? "ring-2 ring-accent" : card.eligible ? "ring-1 ring-accent" : ""
                  }`}
                >
                  {card.thumbUrl ? (
                    <img alt="" src={card.thumbUrl} className="size-full object-cover" />
                  ) : (
                    <span className="flex size-full items-center justify-center">
                      <FrameIcon />
                    </span>
                  )}
                  <span className="absolute top-2 left-2 rounded-pill bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
                    {shotNumberCode(card.number)}
                  </span>
                  {checked ? (
                    <span className="absolute top-2 right-2 flex size-5 items-center justify-center rounded-pill bg-accent text-xs font-bold text-white">
                      ✓
                    </span>
                  ) : null}
                </span>
                <span className="text-xs text-text-muted tabular-nums">{mergeDurationLabel(card.durationMs)}</span>
                <span className="truncate text-xs text-text">{card.description}</span>
              </button>
            );
          })}
          {children ? <div className="col-span-5">{children}</div> : null}
        </div>
      </section>
      {confirmOpen ? (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-scrim p-4 backdrop-blur-md"
          onMouseDown={() => {
            if (!pending) {
              setConfirmOpen(false);
              setMessage(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-labelledby={titleId}
            data-merge-confirm
            className="flex w-[440px] max-w-full flex-col gap-5 rounded-dialog border border-border bg-raised p-6 shadow-card"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2 id={titleId} className="text-base font-bold tracking-[-0.02em] text-text">
              {mergeConfirmCopy(selectedCount)}
            </h2>
            {message ? (
              <p role="alert" className="text-sm text-danger">
                {message}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <SecondaryButton
                type="button"
                disabled={pending}
                onClick={() => {
                  setConfirmOpen(false);
                  setMessage(null);
                }}
              >
                Cancel
              </SecondaryButton>
              <PrimaryButton type="button" disabled={pending || !episodeId} onClick={() => void postMerge(selected)}>
                {mergeSelectedLabel(selectedCount)}
              </PrimaryButton>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
