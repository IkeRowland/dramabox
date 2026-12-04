"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { acceptBeatsEnabled, type StoredBeat } from "../../lib/script/beats";
import { SecondaryButton } from "../ui/SecondaryButton";

type PlanResponse = {
  targetSeconds: number | null;
  beatsAcceptedAt: string | null;
  beats: StoredBeat[];
  script: string;
};

function sameBodies(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  return left.every((body, index) => body === right[index]);
}

function readPlanError(error: unknown): string {
  if (typeof error === "object" && error !== null && "error" in error) {
    const body = (error as { error?: { message?: unknown } }).error;
    if (body && typeof body.message === "string" && body.message.trim() !== "") {
      return body.message;
    }
  }
  return "Check the beats and try again.";
}

export function BeatPlan({
  episodeId,
  targetSeconds,
  beats,
  onPlanReady,
}: {
  episodeId: string;
  targetSeconds: number | null;
  beats: readonly StoredBeat[];
  onPlanReady: (ready: boolean) => void;
}) {
  const router = useRouter();
  const lengthId = useId();
  const sending = useRef(false);
  const savedBodies = beats.map((beat) => beat.body);
  const [lengthDraft, setLengthDraft] = useState(
    targetSeconds === null ? "" : String(targetSeconds),
  );
  const [rows, setRows] = useState<string[]>(savedBodies);
  const [notice, setNotice] = useState("");

  const lengthDirty =
    (targetSeconds === null ? "" : String(targetSeconds)) !== lengthDraft.trim();
  const lengthReady =
    typeof targetSeconds === "number" &&
    Number.isInteger(targetSeconds) &&
    targetSeconds > 0 &&
    !lengthDirty;
  const beatsDirty = !sameBodies(savedBodies, rows);
  const dirty = lengthDirty || beatsDirty;
  const acceptEnabled =
    typeof episodeId === "string" &&
    episodeId.length > 0 &&
    acceptBeatsEnabled({ targetSeconds, beats, dirty });

  function markEditing() {
    onPlanReady(false);
  }

  async function saveLength(next: string) {
    const trimmed = next.trim();
    if (!/^\d+$/.test(trimmed)) {
      setNotice("Set the episode length in whole seconds.");
      return;
    }
    const seconds = Number(trimmed);
    if (!Number.isInteger(seconds) || seconds <= 0 || seconds === targetSeconds) return;
    if (sending.current) return;
    sending.current = true;
    setNotice("");
    try {
      const result = await api<PlanResponse>(`/api/episodes/${episodeId}/beats`, {
        method: "PUT",
        body: JSON.stringify({ targetSeconds: seconds }),
      });
      if (result.script === undefined) {
        setNotice("Check the beats and try again.");
        return;
      }
      onPlanReady(false);
      router.refresh();
    } catch (error) {
      setNotice(readPlanError(error));
    } finally {
      sending.current = false;
    }
  }

  async function saveRows(next: string[]) {
    if (next.some((body) => body.trim() === "")) {
      setNotice("Write each beat before saving.");
      return;
    }
    if (sameBodies(savedBodies, next)) return;
    if (sending.current) return;
    sending.current = true;
    setNotice("");
    try {
      await api<PlanResponse>(`/api/episodes/${episodeId}/beats`, {
        method: "PUT",
        body: JSON.stringify({ beats: next.map((body) => body.trim()) }),
      });
      onPlanReady(false);
      router.refresh();
    } catch (error) {
      setNotice(readPlanError(error));
    } finally {
      sending.current = false;
    }
  }

  async function planBeats() {
    if (!lengthReady || sending.current) return;
    sending.current = true;
    setNotice("");
    try {
      await api<{ jobId: string }>(`/api/episodes/${episodeId}/beats`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      router.refresh();
    } catch (error) {
      setNotice(readPlanError(error));
    } finally {
      sending.current = false;
    }
  }

  async function accept() {
    if (!acceptEnabled || sending.current) return;
    sending.current = true;
    setNotice("");
    try {
      const result = await api<PlanResponse>(`/api/episodes/${episodeId}/beats`, {
        method: "PUT",
        body: JSON.stringify({ accept: true }),
      });
      onPlanReady(result.beatsAcceptedAt !== null);
      router.refresh();
    } catch (error) {
      onPlanReady(false);
      setNotice(readPlanError(error));
    } finally {
      sending.current = false;
    }
  }

  return (
    <div data-beat-plan className="flex shrink-0 flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <label htmlFor={lengthId} className="flex w-40 flex-col gap-1 text-sm font-medium text-text">
          Length
          <input
            id={lengthId}
            data-episode-length
            inputMode="numeric"
            min={1}
            step={1}
            type="number"
            value={lengthDraft}
            aria-label="Episode length in seconds"
            onChange={(event) => {
              markEditing();
              setLengthDraft(event.target.value);
            }}
            onBlur={() => {
              void saveLength(lengthDraft);
            }}
            className="h-10 rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </label>
        <span className="pb-2 text-sm text-text-muted">seconds</span>
      </div>
      <div data-beat-list className="flex flex-col gap-2">
        <p className="text-sm font-medium text-text">Beats</p>
        {rows.length === 0 ? <p className="text-sm text-text-muted">No beats yet.</p> : null}
        <ol className="flex flex-col gap-2">
          {rows.map((body, index) => (
            <li key={`${index}-${savedBodies.length}`} className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor={`${lengthId}-beat-${index}`}>
                Beat {index + 1}
              </label>
              <input
                id={`${lengthId}-beat-${index}`}
                data-beat-body={index + 1}
                value={body}
                onChange={(event) => {
                  markEditing();
                  setRows(rows.map((row, rowIndex) => (rowIndex === index ? event.target.value : row)));
                }}
                onBlur={() => {
                  void saveRows(rows);
                }}
                className="h-10 min-w-0 flex-1 rounded-control border border-border bg-raised px-3 text-sm text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
              <SecondaryButton
                size="compact"
                data-script-action="move-beat-up"
                disabled={index === 0}
                onClick={() => {
                  if (index === 0) return;
                  markEditing();
                  const next = [...rows];
                  const previous = next[index - 1] ?? "";
                  next[index - 1] = next[index] ?? "";
                  next[index] = previous;
                  setRows(next);
                  void saveRows(next);
                }}
              >
                Move up
              </SecondaryButton>
              <SecondaryButton
                size="compact"
                data-script-action="move-beat-down"
                disabled={index === rows.length - 1}
                onClick={() => {
                  if (index === rows.length - 1) return;
                  markEditing();
                  const next = [...rows];
                  const following = next[index + 1] ?? "";
                  next[index + 1] = next[index] ?? "";
                  next[index] = following;
                  setRows(next);
                  void saveRows(next);
                }}
              >
                Move down
              </SecondaryButton>
              <SecondaryButton
                size="compact"
                data-script-action="remove-beat"
                onClick={() => {
                  markEditing();
                  const next = rows.filter((_, rowIndex) => rowIndex !== index);
                  setRows(next);
                  void saveRows(next);
                }}
              >
                Remove
              </SecondaryButton>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex flex-wrap gap-2">
        <SecondaryButton
          data-script-action="add-beat"
          onClick={() => {
            markEditing();
            setRows([...rows, ""]);
          }}
        >
          Add beat
        </SecondaryButton>
        <SecondaryButton data-script-action="plan-beats" disabled={!lengthReady} onClick={() => void planBeats()}>
          Plan beats
        </SecondaryButton>
        <SecondaryButton data-script-action="accept-beats" disabled={!acceptEnabled} onClick={() => void accept()}>
          Accept beats
        </SecondaryButton>
      </div>
      {notice ? (
        <p role="status" data-beat-status className="text-sm text-text">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
