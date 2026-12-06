"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { rewriteConfirmCopy } from "../../lib/jobs/generation-gate";
import { expectedGenerationMs } from "../../lib/jobs/progress";
import { GenerationProgress } from "../jobs/GenerationProgress";
import type { RewritePhase } from "../../lib/jobs/quote";
import {
  characterCountLabel,
  columnPlaceholder,
  columnTitle,
  confirmLockLabel,
  confirmUnlockLabel,
  lockLabel,
  rawAutosaveDelayMs,
  rawSavedStateWord,
  recoverRewriteLabel,
  rewriteAgainLabel,
  rewriteRecoverStatus,
  rewriteRunningStatus,
  scriptActionDisabledSuffix,
  unlockLabel,
  type SavedStateWord,
} from "../../lib/script/column";
import {
  isReversalRepeatMessage,
  lockUnavailableName,
  unlockWarning,
} from "../../lib/script/lock-script";
import { formatLockDate } from "../../lib/script/revisions";
import { dialogueLines, formatDialogueLine } from "../../lib/script/dialogue";
import { RefreshIcon } from "../studio/icons";
import { PrimaryButton } from "../ui/PrimaryButton";
import { SecondaryButton } from "../ui/SecondaryButton";

type SaveScriptResponse = {
  script: string;
  notice?: string;
};

export function ScriptColumn({
  text,
  revision,
  episodeId,
  notice = "",
  rewritePhase,
  recoverJobId = null,
  rewriteStartedAt = null,
  rewriteCompleted = 0,
  rewriteTotal = 1,
  scriptLocked = false,
  scriptLockedAt = null,
  children,
}: {
  text: string;
  revision: string;
  episodeId: string;
  notice?: string;
  rewritePhase: RewritePhase;
  recoverJobId?: string | null;
  rewriteStartedAt?: string | null;
  rewriteCompleted?: number;
  rewriteTotal?: number;
  scriptLocked?: boolean;
  scriptLockedAt?: string | null;
  children?: ReactNode;
}) {
  return (
    <ScriptColumnEditor
      key={revision}
      text={text}
      episodeId={episodeId}
      notice={notice}
      rewritePhase={rewritePhase}
      recoverJobId={recoverJobId}
      rewriteStartedAt={rewriteStartedAt}
      rewriteCompleted={rewriteCompleted}
      rewriteTotal={rewriteTotal}
      scriptLocked={scriptLocked}
      scriptLockedAt={scriptLockedAt}
    >
      {children}
    </ScriptColumnEditor>
  );
}

function ScriptColumnEditor({
  text,
  episodeId,
  notice = "",
  rewritePhase,
  recoverJobId,
  rewriteStartedAt = null,
  rewriteCompleted = 0,
  rewriteTotal = 1,
  scriptLocked = false,
  scriptLockedAt = null,
  children,
}: {
  text: string;
  episodeId: string;
  notice?: string;
  rewritePhase: RewritePhase;
  recoverJobId: string | null;
  rewriteStartedAt?: string | null;
  rewriteCompleted?: number;
  rewriteTotal?: number;
  scriptLocked?: boolean;
  scriptLockedAt?: string | null;
  children?: ReactNode;
}) {
  const titleId = useId();
  const router = useRouter();
  const sending = useRef(false);
  const [draft, setDraft] = useState(text);
  const [savedBaseline, setSavedBaseline] = useState(text);
  const [inFlight, setInFlight] = useState(false);
  const [statusLine, setStatusLine] = useState(notice);
  const [rewriteLocal, setRewriteLocal] = useState<"idle" | "running">("idle");
  const [rewriteError, setRewriteError] = useState("");
  const [rewriteConfirm, setRewriteConfirm] = useState(false);
  const [unlockArmed, setUnlockArmed] = useState(false);
  const showRunning = rewritePhase === "running" || rewriteLocal === "running";
  const showRecover = rewritePhase === "recover" && rewriteLocal !== "running";
  const statusText = showRunning
    ? rewriteRunningStatus
    : showRecover
      ? rewriteRecoverStatus
      : rewriteError || statusLine;
  const title = columnTitle();
  const savedState: SavedStateWord = rawSavedStateWord({
    draft,
    savedRawText: savedBaseline,
    inFlight,
  });
  const rewriteEnabled =
    !scriptLocked &&
    !showRunning &&
    !showRecover &&
    (rewritePhase === "start" || rewritePhase === "finished") &&
    savedState === "Saved" &&
    !inFlight;
  const lockEnabled = !scriptLocked && savedState === "Saved" && draft.trim() !== "" && !inFlight;
  const showConfirmLock = !scriptLocked && isReversalRepeatMessage(statusLine);
  const lockDate =
    scriptLocked && typeof scriptLockedAt === "string" ? formatLockDate(scriptLockedAt) : null;

  const putScript = useCallback(
    async (body: { script: string }) => {
      if (!episodeId || sending.current || scriptLocked) return;
      sending.current = true;
      setInFlight(true);
      if (isReversalRepeatMessage(statusLine)) {
        setStatusLine("");
      }
      try {
        const result = await api<SaveScriptResponse>(`/api/episodes/${episodeId}/script`, {
          method: "PUT",
          body: JSON.stringify(body),
        });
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
      } catch (error) {
        setStatusLine(readApiErrorMessage(error));
        setRewriteError("");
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
      void putScript({ script: draft });
    }, rawAutosaveDelayMs);

    return () => window.clearTimeout(timer);
  }, [episodeId, draft, savedBaseline, inFlight, rewriteLocal, putScript, scriptLocked]);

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

  async function submitRewrite() {
    if (!episodeId || sending.current || !rewriteEnabled) return;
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

  return (
    <section data-script-column="script" aria-labelledby={titleId} className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex shrink-0 items-center justify-between gap-4">
        <h1 id={titleId} className="min-w-0 truncate text-base font-bold text-text">
          {title}
        </h1>
        <div className="flex shrink-0 items-center gap-2">
          <p className="text-sm text-text-muted tabular-nums" data-character-count>
            {characterCountLabel(draft)}
          </p>
          <p className="text-sm text-text-muted" data-saved-state={savedState}>
            {savedState}
          </p>
          {scriptLocked ? null : (
            <ScriptActionButton
              action="rewrite"
              label={rewriteAgainLabel}
              enabled={rewriteEnabled}
              onClick={() => {
                setRewriteConfirm(true);
              }}
            >
              <RefreshIcon />
            </ScriptActionButton>
          )}
          {!scriptLocked ? (
            <ScriptActionButton
              action="lock"
              label={lockLabel}
              enabled={lockEnabled}
              disabledReason={lockUnavailableName}
              tone="primary"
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
          {scriptLocked ? (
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
          {scriptLocked && unlockArmed ? (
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
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden rounded-card border border-border bg-soft p-6">
        {showRunning ? (
          <GenerationProgress
            startedAt={rewriteStartedAt}
            expectedMs={expectedGenerationMs("rewrite") * Math.max(1, rewriteTotal)}
            completed={rewriteCompleted}
            total={Math.max(1, rewriteTotal)}
            label={rewriteRunningStatus}
          />
        ) : statusText ? (
          <p role="status" className="shrink-0 text-sm text-text">
            {statusText}
          </p>
        ) : null}
        {rewriteConfirm ? (
          <div className="flex shrink-0 flex-col gap-2" data-generation-confirm>
            <p className="text-sm text-text">{rewriteConfirmCopy}</p>
            <div className="flex flex-wrap gap-2">
              <SecondaryButton className="self-start" onClick={() => setRewriteConfirm(false)}>
                Cancel
              </SecondaryButton>
              <PrimaryButton
                className="self-start"
                onClick={() => {
                  setRewriteConfirm(false);
                  void submitRewrite();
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
        <DialogueLineList text={draft} />
        <textarea
          aria-labelledby={titleId}
          value={draft}
          readOnly={scriptLocked}
          onChange={(event) => {
            if (scriptLocked) return;
            setDraft(event.target.value);
          }}
          placeholder={columnPlaceholder()}
          spellCheck
          className="min-h-0 w-full flex-1 resize-none bg-transparent text-sm leading-relaxed text-text outline-none placeholder:text-text-faint"
        />
      </div>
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
  tone = "secondary",
  onClick,
  children,
}: {
  action: "rewrite" | "lock" | "confirm-lock" | "unlock" | "confirm-unlock";
  label: string;
  enabled: boolean;
  disabledReason?: string;
  tone?: "primary" | "secondary";
  onClick?: () => void;
  children?: ReactNode;
}) {
  const Button = tone === "primary" ? PrimaryButton : SecondaryButton;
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
    <Button data-script-action={action} onClick={onClick}>
      {children}
      {label}
    </Button>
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
