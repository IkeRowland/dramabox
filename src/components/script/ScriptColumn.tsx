"use client";

import { useId, useState, type ReactNode } from "react";
import { SecondaryButton } from "../ui/SecondaryButton";
import { ChevronRightIcon, RefreshIcon } from "../studio/icons";
import {
  characterCountLabel,
  columnPlaceholder,
  columnTitle,
  rawEmptyStatus,
  rewriteAgainLabel,
  scriptActionDisabledSuffix,
  showRawEmptyStatus,
  skipRewriteLabel,
  type ScriptColumnMode,
} from "../../lib/script/column";

export function ScriptColumn({
  mode,
  text,
  revision,
  children,
}: {
  mode: ScriptColumnMode;
  text: string;
  revision: string;
  children?: ReactNode;
}) {
  return (
    <ScriptColumnEditor key={revision} mode={mode} text={text}>
      {children}
    </ScriptColumnEditor>
  );
}

function ScriptColumnEditor({
  mode,
  text,
  children,
}: {
  mode: ScriptColumnMode;
  text: string;
  children?: ReactNode;
}) {
  const titleId = useId();
  const [draft, setDraft] = useState(text);
  const title = columnTitle(mode);
  const empty = mode === "raw" && showRawEmptyStatus(text);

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
          <DisabledRewriteButton label={skipRewriteLabel}>
            <ChevronRightIcon />
          </DisabledRewriteButton>
          <DisabledRewriteButton label={rewriteAgainLabel}>
            <RefreshIcon />
          </DisabledRewriteButton>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden rounded-card border border-border bg-soft p-6">
        {empty ? (
          <p role="status" className="shrink-0 text-sm text-text">
            {rawEmptyStatus}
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

function DisabledRewriteButton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SecondaryButton disabled aria-disabled="true" className="cursor-not-allowed">
      {children}
      {label}
      <span className="sr-only">{scriptActionDisabledSuffix}</span>
    </SecondaryButton>
  );
}
