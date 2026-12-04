"use client";

import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import type { Fact } from "../../lib/domain/fact";
import type { FactContradiction } from "../../lib/facts/contradiction";
import { rewriteConfirmCopy } from "../../lib/jobs/generation-gate";
import type { RewritePhase } from "../../lib/jobs/quote";
import {
  characterCountLabel,
  columnPlaceholder,
  columnTitle,
  confirmLockLabel,
  confirmUnlockLabel,
  lockLabel,
  rawAutosaveDelayMs,
  rawEmptyStatus,
  rawSavedStateWord,
  recoverRewriteLabel,
  rewriteAgainLabel,
  rewriteRecoverStatus,
  rewriteRunningStatus,
  scriptActionDisabledSuffix,
  showRawEmptyStatus,
  skipRewriteCopiedStatus,
  skipRewriteEnabled,
  skipRewriteLabel,
  startRewriteLabel,
  unlockLabel,
  type SavedStateWord,
  type ScriptColumnMode,
} from "../../lib/script/column";
import {
  isReversalRepeatMessage,
  lockUnavailableName,
  unlockWarning,
} from "../../lib/script/lock-script";
import { formatLockDate } from "../../lib/script/revisions";
import {
  rawUploadAccept,
  readRawUpload,
  uploadHelp,
  uploadLabel,
} from "../../lib/script/upload";
import { ChevronRightIcon, RefreshIcon, UploadIcon } from "../studio/icons";
import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";
import { rewritePlanReady, type StoredBeat } from "../../lib/script/beats";
import { dialogueLines, formatDialogueLine } from "../../lib/script/dialogue";
import { BeatPlan } from "./BeatPlan";
import { FactLedger } from "./FactLedger";

type ScriptColumnBase = {
  text: string;
  revision: string;
  children?: ReactNode;
  notice?: string;
  facts?: Fact[];
  contradiction?: FactContradiction | null;
  sourceTitles?: Record<string, string>;
  targetSeconds?: number | null;
  beatsAccepted?: boolean;
  beats?: readonly StoredBeat[];
};

type ScriptColumnProps =
  | (ScriptColumnBase & { mode: "raw"; episodeId: string })
  | (ScriptColumnBase & {
      mode: "rewrite";
      episodeId: string;
      rewritePhase: RewritePhase;
      recoverJobId?: string | null;
      scriptLocked?: boolean;
      scriptLockedAt?: string | null;
    });

type SaveRawResponse = {
  rawText: string;
  script: string;
  notice?: string;
};

export function ScriptColumn(props: ScriptColumnProps) {
  return (
    <ScriptColumnEditor
      key={props.revision}
      mode={props.mode}
      text={props.text}
      episodeId={props.episodeId}
      notice={props.notice}
      rewritePhase={props.mode === "rewrite" ? props.rewritePhase : "blocked"}
      recoverJobId={props.mode === "rewrite" ? (props.recoverJobId ?? null) : null}
      facts={props.facts ?? []}
      contradiction={props.contradiction ?? null}
      scriptLocked={props.mode === "rewrite" ? (props.scriptLocked ?? false) : false}
      scriptLockedAt={props.mode === "rewrite" ? (props.scriptLockedAt ?? null) : null}
      sourceTitles={props.sourceTitles ?? {}}
      targetSeconds={props.targetSeconds ?? null}
      beatsAccepted={props.beatsAccepted ?? false}
      beats={props.beats ?? []}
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
  rewritePhase,
  recoverJobId,
  facts = [],
  contradiction = null,
  scriptLocked = false,
  scriptLockedAt = null,
  sourceTitles = {},
  targetSeconds = null,
  beatsAccepted = false,
  beats = [],
  children,
}: {
  mode: ScriptColumnMode;
  text: string;
  episodeId?: string;
  notice?: string;
  rewritePhase: RewritePhase;
  recoverJobId: string | null;
  facts?: Fact[];
  contradiction?: FactContradiction | null;
  scriptLocked?: boolean;
  scriptLockedAt?: string | null;
  sourceTitles?: Record<string, string>;
  targetSeconds?: number | null;
  beatsAccepted?: boolean;
  beats?: readonly StoredBeat[];
  children?: ReactNode;
}) {
  const titleId = useId();
  const router = useRouter();
  const sending = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(text);
  const [savedBaseline, setSavedBaseline] = useState(text);
  const [inFlight, setInFlight] = useState(false);
  const [statusLine, setStatusLine] = useState(notice);
  const [rewriteLocal, setRewriteLocal] = useState<"idle" | "running">("idle");
  const [rewriteError, setRewriteError] = useState("");
  const [rewriteConfirm, setRewriteConfirm] = useState<null | "start" | "again">(null);
  const [unlockArmed, setUnlockArmed] = useState(false);
  const [planReady, setPlanReady] = useState(() =>
    rewritePlanReady({
      targetSeconds,
      beatsAccepted,
      beats,
    }),
  );
  const showRunning = mode === "rewrite" && (rewritePhase === "running" || rewriteLocal === "running");
  const showStart = mode === "rewrite" && rewritePhase === "start" && rewriteLocal !== "running";
  const showRecover = mode === "rewrite" && rewritePhase === "recover" && rewriteLocal !== "running";
  const statusText = showRunning
    ? rewriteRunningStatus
    : showRecover
      ? rewriteRecoverStatus
      : rewriteError || statusLine;
  const title = columnTitle(mode);
  const empty = mode === "raw" && showRawEmptyStatus(draft);
  const savedState: SavedStateWord = rawSavedStateWord({
    draft,
    savedRawText: savedBaseline,
    inFlight,
  });
  const skipEnabled =
    mode === "raw" &&
    typeof episodeId === "string" &&
    episodeId.length > 0 &&
    skipRewriteEnabled({ savedState, savedRawText: savedBaseline });
  const phaseAllowsAgain =
    mode === "rewrite" &&
    rewritePhase === "finished" &&
    savedState === "Saved" &&
    rewriteLocal !== "running";
  const rewriteAgainEnabled = phaseAllowsAgain && planReady;
  const againReason = phaseAllowsAgain && !planReady
    ? " is unavailable until the beats are accepted."
    : scriptActionDisabledSuffix;
  const lockEnabled =
    mode === "rewrite" &&
    !scriptLocked &&
    savedState === "Saved" &&
    draft.trim() !== "" &&
    !inFlight;
  const showConfirmLock = mode === "rewrite" && !scriptLocked && isReversalRepeatMessage(statusLine);
  const lockDate =
    mode === "rewrite" && scriptLocked && typeof scriptLockedAt === "string"
      ? formatLockDate(scriptLockedAt)
      : null;

  const putScript = useCallback(
    async (body: { rawText: string } | { skipRewrite: true } | { script: string }) => {
      if (!episodeId || sending.current || scriptLocked) return;
      sending.current = true;
      setInFlight(true);
      if (isReversalRepeatMessage(statusLine)) {
        setStatusLine("");
      }
      try {
        const result = await api<SaveRawResponse>(`/api/episodes/${episodeId}/script`, {
          method: "PUT",
          body: JSON.stringify(body),
        });
        if ("script" in body) {
          if (typeof result?.script !== "string") {
            setStatusLine("Check the text and try again.");
            return;
          }
          setSavedBaseline(result.script);
          if (result.script !== draft) {
            setDraft(result.script);
          }
          if (typeof result.notice === "string" && result.notice.trim() !== "") {
            setStatusLine(result.notice);
          } else {
            setStatusLine("");
          }
          setRewriteError("");
          return;
        }
        if (typeof result?.rawText !== "string") {
          setStatusLine("Check the text and try again.");
          return;
        }
        setSavedBaseline(result.rawText);
        if ("skipRewrite" in body) {
          setStatusLine(skipRewriteCopiedStatus);
        }
      } catch (error) {
        setStatusLine(readApiErrorMessage(error));
        if ("script" in body) {
          setRewriteError("");
        }
      } finally {
        sending.current = false;
        setInFlight(false);
      }
    },
    [episodeId, draft, scriptLocked, statusLine],
  );

  useEffect(() => {
    if (!episodeId || scriptLocked) return;
    if (inFlight || draft === savedBaseline) return;
    if (rewriteLocal === "running") return;

    const timer = window.setTimeout(() => {
      if (mode === "raw") {
        void putScript({ rawText: draft });
        return;
      }
      void putScript({ script: draft });
    }, rawAutosaveDelayMs);

    return () => window.clearTimeout(timer);
  }, [mode, episodeId, draft, savedBaseline, inFlight, rewriteLocal, putScript, scriptLocked]);

  async function lockScript(confirmRepeat: boolean) {
    if (scriptLocked || !episodeId || sending.current) return;
    if (savedState !== "Saved" || draft.trim() === "" || inFlight) return;
    sending.current = true;
    setRewriteError("");
    try {
      await api<{ scriptLockedAt: string | null; status: string }>(`/api/episodes/${episodeId}/lock`, {
        method: "POST",
        body: JSON.stringify({ action: "lock", confirmRepeat }),
      });
      router.refresh();
    } catch (error) {
      setStatusLine(readApiErrorMessage(error));
    } finally {
      sending.current = false;
    }
  }

  async function confirmUnlock() {
    if (!scriptLocked || !episodeId || sending.current) return;
    sending.current = true;
    setRewriteError("");
    try {
      await api<{ scriptLockedAt: string | null; status: string }>(`/api/episodes/${episodeId}/lock`, {
        method: "POST",
        body: JSON.stringify({ action: "unlock", confirmClear: true }),
      });
      router.refresh();
    } catch (error) {
      setStatusLine(readApiErrorMessage(error));
    } finally {
      sending.current = false;
    }
  }

  async function startRewrite() {
    if (!episodeId || sending.current || !planReady) return;
    sending.current = true;
    setRewriteError("");
    setRewriteLocal("running");
    try {
      await api<{ jobId: string }>(`/api/episodes/${episodeId}/rewrite`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      router.refresh();
    } catch (error) {
      setRewriteLocal("idle");
      setRewriteError(readApiErrorMessage(error));
    } finally {
      sending.current = false;
    }
  }

  async function rewriteAgain() {
    if (!episodeId || sending.current) return;
    if (rewritePhase !== "finished" || draft !== savedBaseline || inFlight || !planReady) return;
    sending.current = true;
    setRewriteError("");
    setRewriteLocal("running");
    try {
      await api<{ jobId: string }>(`/api/episodes/${episodeId}/rewrite`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      router.refresh();
    } catch (error) {
      setRewriteLocal("idle");
      setRewriteError(readApiErrorMessage(error));
    } finally {
      sending.current = false;
    }
  }

  async function recoverRewrite() {
    if (!episodeId || !recoverJobId || sending.current) return;
    sending.current = true;
    try {
      await api<{ jobId: string }>(`/api/jobs/${recoverJobId}/recover`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      router.refresh();
    } catch (error) {
      setRewriteError(readApiErrorMessage(error));
    } finally {
      sending.current = false;
    }
  }

  async function onUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const result = await readRawUpload(file.name, new Uint8Array(await file.arrayBuffer()));
    if ("error" in result) {
      setStatusLine(result.error);
      return;
    }
    setStatusLine("");
    setDraft(result.text);
  }

  return (
    <section data-script-column={mode} aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 items-center justify-between gap-4">
        <h1 id={titleId} className="min-w-0 truncate text-base font-bold text-text">
          {title}
        </h1>
        <div className="flex shrink-0 items-center gap-2">
          {mode === "raw" ? (
            <>
              <SecondaryButton
                data-script-action="upload"
                aria-label={uploadHelp}
                onClick={() => fileInput.current?.click()}
              >
                <UploadIcon />
                {uploadLabel}
              </SecondaryButton>
              <input
                ref={fileInput}
                type="file"
                accept={rawUploadAccept}
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  void onUpload(event);
                }}
              />
            </>
          ) : null}
          <p className="text-sm text-text-muted tabular-nums" data-character-count>
            {characterCountLabel(draft)}
          </p>
          <p className="text-sm text-text-muted" data-saved-state={savedState}>
            {savedState}
          </p>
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
          <ScriptActionButton
            action="rewrite-again"
            label={rewriteAgainLabel}
            enabled={rewriteAgainEnabled}
            disabledReason={againReason}
            onClick={() => {
              setRewriteConfirm("again");
            }}
          >
            <RefreshIcon />
          </ScriptActionButton>
          {mode === "rewrite" && !scriptLocked ? (
            <ScriptActionButton
              action="lock"
              label={lockLabel}
              enabled={lockEnabled}
              disabledReason={lockUnavailableName}
              onClick={() => {
                void lockScript(false);
              }}
            />
          ) : null}
          {showConfirmLock ? (
            <ScriptActionButton
              action="confirm-lock"
              label={confirmLockLabel}
              enabled={savedState === "Saved" && !inFlight}
              disabledReason=""
              onClick={() => {
                void lockScript(true);
              }}
            />
          ) : null}
          {lockDate ? (
            <p className="text-sm text-text-muted" data-lock-date>
              {lockDate}
            </p>
          ) : null}
          {mode === "rewrite" && scriptLocked ? (
            <ScriptActionButton
              action="unlock"
              label={unlockLabel}
              enabled
              onClick={() => {
                setRewriteError("");
                setUnlockArmed(true);
                setStatusLine(unlockWarning);
              }}
            />
          ) : null}
          {mode === "rewrite" && scriptLocked && unlockArmed ? (
            <ScriptActionButton
              action="confirm-unlock"
              label={confirmUnlockLabel}
              enabled
              onClick={() => {
                void confirmUnlock();
              }}
            />
          ) : null}
        </div>
      </div>
      {episodeId ? (
        <BeatPlan
          episodeId={episodeId}
          targetSeconds={targetSeconds}
          beats={beats}
          onPlanReady={setPlanReady}
        />
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden rounded-card border border-border bg-soft p-6">
        {empty ? (
          <p role="status" className="shrink-0 text-sm text-text">
            {rawEmptyStatus}
          </p>
        ) : null}
        {statusText ? (
          <p role="status" className="shrink-0 text-sm text-text">
            {statusText}
          </p>
        ) : null}
        {showStart && rewriteConfirm !== "start" ? (
          <PrimaryButton
            className="self-start"
            data-script-action="start-rewrite"
            disabled={!planReady}
            onClick={() => setRewriteConfirm("start")}
          >
            {startRewriteLabel}
          </PrimaryButton>
        ) : null}
        {rewriteConfirm ? (
          <div className="flex shrink-0 flex-col gap-2" data-generation-confirm>
            <p className="text-sm text-text">{rewriteConfirmCopy}</p>
            <div className="flex flex-wrap gap-2">
              <SecondaryButton className="self-start" onClick={() => setRewriteConfirm(null)}>
                Cancel
              </SecondaryButton>
              <PrimaryButton
                className="self-start"
                onClick={() => {
                  const kind = rewriteConfirm;
                  setRewriteConfirm(null);
                  if (kind === "start") void startRewrite();
                  if (kind === "again") void rewriteAgain();
                }}
              >
                Confirm
              </PrimaryButton>
            </div>
          </div>
        ) : null}
        {showRecover ? (
          <SecondaryButton className="self-start" data-script-action="recover" onClick={() => void recoverRewrite()}>
            {recoverRewriteLabel}
          </SecondaryButton>
        ) : null}
        {mode === "rewrite" ? <DialogueLineList text={draft} /> : null}
        <textarea
          aria-labelledby={titleId}
          value={draft}
          readOnly={scriptLocked}
          onChange={(event) => {
            if (scriptLocked) return;
            setDraft(event.target.value);
          }}
          placeholder={columnPlaceholder(mode)}
          spellCheck
          className="min-h-0 w-full flex-1 resize-none bg-transparent text-sm leading-relaxed text-text outline-none placeholder:text-text-faint"
        />
      </div>
      {mode === "rewrite" && episodeId ? (
        <FactLedger
          episodeId={episodeId}
          facts={facts}
          contradiction={contradiction}
          sourceTitles={sourceTitles}
        />
      ) : null}
      {children ? <div className="shrink-0">{children}</div> : null}
    </section>
  );
}

function DialogueLineList({ text }: { text: string }) {
  const lines = dialogueLines(text);
  if (lines.length === 0) return null;
  return (
    <ul aria-label="Dialogue" className="shrink-0" data-dialogue-lines>
      {lines.map((line, index) => (
        <li key={`${line.name}:${line.text}:${index}`} className="text-sm text-text" data-delivery={line.delivery}>
          {formatDialogueLine(line)}
        </li>
      ))}
    </ul>
  );
}

function ScriptActionButton({
  action,
  label,
  enabled,
  disabledReason = scriptActionDisabledSuffix,
  onClick,
  children,
}: {
  action: "skip-rewrite" | "rewrite-again" | "lock" | "confirm-lock" | "unlock" | "confirm-unlock";
  label: string;
  enabled: boolean;
  disabledReason?: string;
  onClick?: () => void;
  children?: ReactNode;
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
        {disabledReason ? <span className="sr-only">{disabledReason}</span> : null}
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
