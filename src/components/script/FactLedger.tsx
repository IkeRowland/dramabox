"use client";

import { useEffect, useId, useRef, useState } from "react";
import { api } from "../../lib/api";
import type { Fact, FactKind } from "../../lib/domain/fact";
import { factContradictionMessage, type FactContradiction } from "../../lib/facts/contradiction";
import { sceneNumberPattern, sceneNumberRank, spanLabel } from "../../lib/facts/span";
import { rawAutosaveDelayMs } from "../../lib/script/column";
import { SecondaryButton } from "../ui/SecondaryButton";
import { TextField } from "../ui/TextField";

type DraftFact = {
  key: string;
  id?: string;
  kind: FactKind;
  subject: string;
  statement: string;
  stillTrue: boolean;
  sourceEpisodeId?: string;
  fromScene: string;
  untilScene: string;
};

const kindOptions: { value: FactKind; label: string }[] = [
  { value: "motive", label: "Motive" },
  { value: "wardrobe", label: "Wardrobe" },
  { value: "prop", label: "Prop" },
  { value: "event", label: "Event" },
];

function isKind(value: string): value is FactKind {
  return value === "motive" || value === "wardrobe" || value === "prop" || value === "event";
}

function draftFromFact(fact: Fact, key: string): DraftFact {
  return {
    key,
    id: fact.id,
    kind: fact.kind,
    subject: fact.subject,
    statement: fact.statement,
    stillTrue: fact.stillTrue,
    sourceEpisodeId: fact.sourceEpisodeId,
    fromScene: fact.fromScene,
    untilScene: fact.untilScene ?? "",
  };
}

function inheritedSourceLine(
  row: DraftFact,
  episodeId: string,
  sourceTitles: Record<string, string>,
): string | null {
  if (!row.id || row.sourceEpisodeId === episodeId) return null;
  const title = row.sourceEpisodeId ? sourceTitles[row.sourceEpisodeId] : undefined;
  if (typeof title === "string" && title !== "") return `From ${title}`;
  return "From an earlier episode";
}

function readFactError(error: unknown): string {
  if (typeof error === "object" && error !== null && "error" in error) {
    const body = (error as { error?: { message?: unknown } }).error;
    if (body && typeof body.message === "string" && body.message.trim() !== "") {
      return body.message;
    }
  }
  return "Check the fact and try again.";
}

export function FactLedger({
  episodeId,
  facts,
  contradiction,
  sourceTitles = {},
}: {
  episodeId: string;
  facts: Fact[];
  contradiction: FactContradiction | null;
  sourceTitles?: Record<string, string>;
}) {
  const headingId = useId();
  const fieldId = useId();
  const [rows, setRows] = useState<DraftFact[]>(() =>
    facts.map((fact) => draftFromFact(fact, fact.id)),
  );
  const [message, setMessage] = useState("");
  const rowsRef = useRef(rows);
  const timers = useRef(new Map<string, number>());
  const creating = useRef<string | null>(null);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
    };
  }, []);

  function replaceRow(key: string, nextRow: DraftFact) {
    const next = rowsRef.current.map((item) => (item.key === key ? nextRow : item));
    rowsRef.current = next;
    setRows(next);
  }

  function schedule(row: DraftFact, immediate: boolean) {
    const existing = timers.current.get(row.key);
    if (existing !== undefined) window.clearTimeout(existing);
    if (row.subject.trim() === "" || row.statement.trim() === "") return;
    if (!sceneNumberPattern.test(row.fromScene.trim())) return;
    if (row.untilScene.trim() !== "" && !sceneNumberPattern.test(row.untilScene.trim())) return;
    if (!row.id && creating.current !== null) return;
    const delay = immediate ? 0 : rawAutosaveDelayMs;
    const timer = window.setTimeout(() => {
      timers.current.delete(row.key);
      void persist(row.key);
    }, delay);
    timers.current.set(row.key, timer);
  }

  function updateRow(key: string, patch: Partial<DraftFact>, immediate: boolean) {
    const current = rowsRef.current.find((item) => item.key === key);
    if (!current) return;
    const next = { ...current, ...patch };
    replaceRow(key, next);
    schedule(next, immediate && typeof next.id === "string");
  }

  async function persist(key: string) {
    const row = rowsRef.current.find((item) => item.key === key);
    if (!row) return;
    if (row.subject.trim() === "" || row.statement.trim() === "") return;
    if (!sceneNumberPattern.test(row.fromScene.trim())) return;
    if (row.untilScene.trim() !== "" && !sceneNumberPattern.test(row.untilScene.trim())) return;
    if (!row.id && creating.current !== null) return;
    if (!row.id) creating.current = key;
    const untilScene = row.untilScene.trim();
    const sent = {
      id: row.id,
      kind: row.kind,
      subject: row.subject,
      statement: row.statement,
      stillTrue: untilScene === "",
      fromScene: row.fromScene.trim(),
      untilScene,
    };
    try {
      const result = await api<{ fact: Fact }>(`/api/episodes/${episodeId}/facts`, {
        method: "PUT",
        body: JSON.stringify({
          ...(sent.id ? { id: sent.id } : {}),
          kind: sent.kind,
          subject: sent.subject,
          statement: sent.statement,
          stillTrue: sent.stillTrue,
          fromScene: sent.fromScene,
          untilScene: sent.untilScene === "" ? null : sent.untilScene,
        }),
      });
      const saved = draftFromFact(result.fact, key);
      const current = rowsRef.current.find((item) => item.key === key);
      const dirty =
        current !== undefined &&
        (current.kind !== sent.kind ||
          current.subject !== sent.subject ||
          current.statement !== sent.statement ||
          current.stillTrue !== sent.stillTrue ||
          current.fromScene.trim() !== sent.fromScene ||
          current.untilScene.trim() !== sent.untilScene);
      const merged =
        dirty && current
          ? { ...current, id: saved.id, sourceEpisodeId: saved.sourceEpisodeId }
          : saved;
      if (!sent.id) {
        const next = rowsRef.current.map((item) => {
          if (item.key === key) return merged;
          if (
            item.id &&
            item.kind === saved.kind &&
            item.subject.trim() === saved.subject &&
            item.untilScene.trim() === ""
          ) {
            const openRank = sceneNumberRank(item.fromScene.trim());
            const nextRank = sceneNumberRank(saved.fromScene);
            if (openRank !== null && nextRank !== null && openRank <= nextRank) {
              return { ...item, untilScene: saved.fromScene, stillTrue: false };
            }
          }
          return item;
        });
        rowsRef.current = next;
        setRows(next);
      } else {
        replaceRow(key, merged);
      }
      setMessage("");
      if (dirty) void persist(key);
    } catch (error) {
      setMessage(readFactError(error));
    } finally {
      if (!sent.id && creating.current === key) creating.current = null;
    }
  }

  function addFact() {
    const row: DraftFact = {
      key: crypto.randomUUID(),
      kind: "motive",
      subject: "",
      statement: "",
      stillTrue: true,
      fromScene: "S01",
      untilScene: "",
    };
    const next = [...rowsRef.current, row];
    rowsRef.current = next;
    setRows(next);
  }

  return (
    <section aria-labelledby={headingId} className="flex shrink-0 flex-col gap-3">
      <h2 id={headingId} className="text-sm font-bold text-text">
        Facts
      </h2>
      {contradiction ? (
        <p role="status" className="text-sm text-text">
          {factContradictionMessage(contradiction)}
        </p>
      ) : null}
      {message ? (
        <p role="status" className="text-sm text-text">
          {message}
        </p>
      ) : null}
      {rows.length === 0 ? <p className="text-sm text-text">No facts yet.</p> : null}
      {rows.map((row) => {
        const typeId = `${fieldId}-${row.key}-type`;
        const subjectId = `${fieldId}-${row.key}-subject`;
        const statementId = `${fieldId}-${row.key}-statement`;
        const stillId = `${fieldId}-${row.key}-still`;
        const fromId = `${fieldId}-${row.key}-from`;
        const untilId = `${fieldId}-${row.key}-until`;
        const fromLine = inheritedSourceLine(row, episodeId, sourceTitles);
        const span = spanLabel(row.fromScene, row.untilScene);
        return (
          <div key={row.key} className="flex flex-col gap-3">
            <label htmlFor={typeId} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
              Type
              <select
                id={typeId}
                value={row.kind}
                onChange={(event) => {
                  const value = event.target.value;
                  if (!isKind(value)) return;
                  updateRow(row.key, { kind: value }, false);
                }}
                className="h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                {kindOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <TextField
              id={subjectId}
              label="Subject"
              value={row.subject}
              onChange={(event) => updateRow(row.key, { subject: event.target.value }, false)}
            />
            <TextField
              id={statementId}
              label="Statement"
              value={row.statement}
              onChange={(event) => updateRow(row.key, { statement: event.target.value }, false)}
            />
            <p className="text-sm text-text">{span}</p>
            <TextField
              id={fromId}
              label="From scene"
              value={row.fromScene}
              onChange={(event) => updateRow(row.key, { fromScene: event.target.value }, false)}
            />
            <TextField
              id={untilId}
              label="Until scene"
              value={row.untilScene}
              onChange={(event) => {
                const untilScene = event.target.value;
                updateRow(
                  row.key,
                  { untilScene, stillTrue: untilScene.trim() === "" },
                  false,
                );
              }}
            />
            {fromLine ? <p className="text-sm text-text">{fromLine}</p> : null}
            <label htmlFor={stillId} className="flex items-center gap-2 text-sm font-medium text-text">
              <input
                id={stillId}
                type="checkbox"
                checked={row.untilScene.trim() === ""}
                onChange={(event) => {
                  const stillTrue = event.target.checked;
                  updateRow(
                    row.key,
                    {
                      stillTrue,
                      untilScene: stillTrue ? "" : row.untilScene.trim() === "" ? row.fromScene : row.untilScene,
                    },
                    true,
                  );
                }}
              />
              {row.untilScene.trim() === "" ? "Still true" : "No longer true"}
            </label>
          </div>
        );
      })}
      <SecondaryButton className="self-start" onClick={addFact}>
        Add fact
      </SecondaryButton>
    </section>
  );
}
