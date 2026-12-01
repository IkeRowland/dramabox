"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import {
  characterCountLabel,
  columnPlaceholder,
  columnTitle,
  rawAutosaveDelayMs,
  rawEmptyStatus,
  rawSavedStateWord,
  rewriteAgainLabel,
  scriptActionDisabledSuffix,
  showRawEmptyStatus,
  skipRewriteCopiedStatus,
  skipRewriteEnabled,
  skipRewriteLabel,
  type SavedStateWord,
  type ScriptColumnMode,
} from "../../lib/script/column";
import { ChevronRightIcon, RefreshIcon } from "../studio/icons";
import { SecondaryButton } from "../ui/SecondaryButton";

type ScriptColumnBase = {
  text: string;
  revision: string;
  children?: ReactNode;
  notice?: string;
};

type ScriptColumnProps =
  | (ScriptColumnBase & { mode: "raw"; episodeId: string })
  | (ScriptColumnBase & { mode: "rewrite" });

type SaveRawResponse = {
  rawText: string;
  script: string;
};

export function ScriptColumn(props: ScriptColumnProps) {
  const episodeId = props.mode === "raw" ? props.episodeId : undefined;
  return (
    <ScriptColumnEditor
      key={props.revision}
      mode={props.mode}
      text={props.text}
      episodeId={episodeId}
      notice={props.notice}
    >
      {props.children}
    </ScriptColumnEditor>
  );
}

function ScriptColumnEditor({
  mode,
  text,
  episodeId,
  notice = "",
  children,
}: {
  mode: ScriptColumnMode;
  text: string;
  episodeId?: string;
  notice?: string;
  children?: ReactNode;
}) {
  const titleId = useId();
  const sending = useRef(false);
  const [draft, setDraft] = useState(text);
  const [savedRaw, setSavedRaw] = useState(text);
  const [inFlight, setInFlight] = useState(false);
  const [statusLine, setStatusLine] = useState(notice);
  const title = columnTitle(mode);
  const empty = mode === "raw" && showRawEmptyStatus(draft);
  const savedState: SavedStateWord | null =
    mode === "raw" ? rawSavedStateWord({ draft, savedRawText: savedRaw, inFlight }) : null;
  const skipEnabled =
    savedState !== null &&
    typeof episodeId === "string" &&
    episodeId.length > 0 &&
    skipRewriteEnabled({ savedState, savedRawText: savedRaw });

  const putScript = useCallback(
    async (body: { rawText: string } | { skipRewrite: true }) => {
      if (!episodeId || sending.current) return;
      sending.current = true;
      setInFlight(true);
      try {
        const result = await api<SaveRawResponse>(`/api/episodes/${episodeId}/script`, {
          method: "PUT",
          body: JSON.stringify(body),
        });
        if (typeof result?.rawText !== "string") {
          setStatusLine("Check the text and try again.");
          return;
        }
        setSavedRaw(result.rawText);
        if ("skipRewrite" in body) {
          setStatusLine(skipRewriteCopiedStatus);
        }
      } catch (error) {
        setStatusLine(readApiErrorMessage(error));
      } finally {
        sending.current = false;
        setInFlight(false);
      }
    },
    [episodeId],
  );

  useEffect(() => {
    if (mode !== "raw" || !episodeId) return;
    if (inFlight || draft === savedRaw) return;

    const timer = window.setTimeout(() => {
      void putScript({ rawText: draft });
    }, rawAutosaveDelayMs);

    return () => window.clearTimeout(timer);
  }, [mode, episodeId, draft, savedRaw, inFlight, putScript]);

  return (
    <section data-script-column={mode} aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 items-center justify-between gap-4">
        <h1 id={titleId} className="min-w-0 truncate text-base font-bold text-text">
          {title}
        </h1>
        <div className="flex shrink-0 items-center gap-2">
          <p className="text-sm text-text-muted tabular-nums" data-character-count>
            {characterCountLabel(draft)}
          </p>
          {savedState ? (
            <p className="text-sm text-text-muted" data-saved-state={savedState}>
              {savedState}
            </p>
          ) : null}
          <ScriptActionButton
            action="skip-rewrite"
            label={skipRewriteLabel}
            enabled={skipEnabled}
            onClick={() => {
              void putScript({ skipRewrite: true });
            }}
          >
            <ChevronRightIcon />
          </ScriptActionButton>
          <ScriptActionButton action="rewrite-again" label={rewriteAgainLabel} enabled={false}>
            <RefreshIcon />
          </ScriptActionButton>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden rounded-card border border-border bg-soft p-6">
        {empty ? (
          <p role="status" className="shrink-0 text-sm text-text">
            {rawEmptyStatus}
          </p>
        ) : null}
        {statusLine ? (
          <p role="status" className="shrink-0 text-sm text-text">
            {statusLine}
          </p>
        ) : null}
        {children ? <div className="shrink-0">{children}</div> : null}
        <textarea
          aria-labelledby={titleId}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={columnPlaceholder(mode)}
          spellCheck
          className="min-h-0 w-full flex-1 resize-none bg-transparent text-sm leading-relaxed text-text outline-none placeholder:text-text-faint"
        />
      </div>
    </section>
  );
}

function ScriptActionButton({
  action,
  label,
  enabled,
  onClick,
  children,
}: {
  action: "skip-rewrite" | "rewrite-again";
  label: string;
  enabled: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  if (!enabled) {
    return (
      <SecondaryButton
        disabled
        aria-disabled="true"
        className="cursor-not-allowed"
        data-script-action={action}
      >
        {children}
        {label}
        <span className="sr-only">{scriptActionDisabledSuffix}</span>
      </SecondaryButton>
    );
  }

  return (
    <SecondaryButton data-script-action={action} onClick={onClick}>
      {children}
      {label}
    </SecondaryButton>
  );
}

function readApiErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "error" in error) {
    const body = (error as { error?: { message?: unknown } }).error;
    if (body && typeof body.message === "string" && body.message.trim() !== "") {
      return body.message;
    }
  }
  return "Check the text and try again.";
}
