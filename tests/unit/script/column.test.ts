import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { ScriptColumn } from "../../../src/components/script/ScriptColumn";
import { lockUnavailableName, reversalRepeatMessage, unlockWarning } from "../../../src/lib/script/lock-script";
import {
  characterCount,
  characterCountLabel,
  columnPlaceholder,
  columnTitle,
  rawAutosaveDelayMs,
  rawSavedStateWord,
  rewriteAgainLabel,
  rewriteEmptySentence,
  rewriteRunningStatus,
  scriptActionDisabledName,
  scriptActionDisabledSuffix,
} from "../../../src/lib/script/column";
import { jobPollIntervalMs } from "../../../src/lib/studio/frame";
import { rewriteConfirmCopy } from "../../../src/lib/jobs/generation-gate";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

test("script column copy is one script title", () => {
  expect(columnTitle()).toBe("Script");
  expect(columnPlaceholder()).toBe(rewriteEmptySentence);
  expect(rewriteAgainLabel).toBe("Rewrite");
  expect(rewriteEmptySentence).toBe("The rewrite turns this draft into a shooting script.");
  const copy = readFileSync("src/lib/script/column.ts", "utf8");
  expect(copy).not.toContain("skipRewriteLabel");
  expect(copy).not.toContain("rawTitle");
  expect(copy).not.toContain('"raw"');
});

test("character count follows the text in the well", () => {
  expect(characterCount("")).toBe(0);
  expect(characterCount("Hello draft")).toBe(11);
  expect(characterCount("a😀")).toBe(2);
  expect(characterCountLabel("")).toBe("0 characters");
  expect(characterCountLabel("A")).toBe("1 character");
  expect(characterCountLabel("Hello draft")).toBe("11 characters");
});

test("script autosave uses the saved-state words and an 800ms delay", () => {
  expect(rawAutosaveDelayMs).toBe(800);
  expect(rawSavedStateWord({ draft: "Hello", savedRawText: "Hello", inFlight: true })).toBe("Saving");
  expect(rawSavedStateWord({ draft: "Hello", savedRawText: "Hello", inFlight: false })).toBe("Saved");
  expect(rawSavedStateWord({ draft: "Hello!", savedRawText: "Hello", inFlight: false })).toBe(
    "Unsaved",
  );
});

function buttonMarkup(html: string, action: string): string {
  const matched = html.match(
    new RegExp(`<button\\b(?=[^>]*data-script-action="${action}")[^>]*>[\\s\\S]*?</button>`),
  );
  return matched?.[0] ?? "";
}

function withoutClass(tag: string): string {
  return tag.replace(/\sclass="[^"]*"/g, "");
}

test("disabled rewrite actions keep a reason in the accessible name", () => {
  expect(scriptActionDisabledName("Rewrite")).toContain("unavailable until a rewrite can run");
});

test("the script column shows the editor, the count, Rewrite, and Lock", () => {
  const html = renderToStaticMarkup(
    createElement(ScriptColumn, {
      text: "INT. ROOM",
      revision: "script",
      episodeId: "episode-1",
      rewritePhase: "finished",
    }),
  );
  expect(html).toContain("Script");
  expect(html).toContain("INT. ROOM");
  expect(html).toContain("9 characters");
  expect(html).toContain("Saved");
  expect(html).toContain('data-saved-state="Saved"');
  expect(html).toContain('data-script-column="script"');
  const rewrite = buttonMarkup(html, "rewrite");
  expect(rewrite).toContain("Rewrite");
  expect(withoutClass(rewrite)).not.toContain("disabled");
  expect(rewrite).not.toContain(scriptActionDisabledSuffix);
  const lock = buttonMarkup(html, "lock");
  expect(lock).toContain("Lock");
  expect(lock).toContain("bg-primary");
  expect(withoutClass(lock)).not.toContain("disabled");
  expect(html).not.toContain("Skip rewrite");
  expect(html).not.toContain("Rewrite again");
  expect(html).not.toContain("Start Rewrite");
  expect(html).not.toContain("data-episode-length");
  expect(html).not.toContain("data-beat-list");
  expect(html).not.toContain("Accept beats");
  expect(html).not.toContain(">Facts<");
  expect(html).not.toContain("No facts yet.");
  expect(html).not.toContain(scriptActionDisabledSuffix);
});

test("rewrite phases show one running sentence, Rewrite, or Recover", () => {
  const running = renderToStaticMarkup(
    createElement(ScriptColumn, {
      text: "INT. ROOM",
      revision: "running",
      episodeId: "episode-1",
      rewritePhase: "running",
    }),
  );
  expect(running).toContain(rewriteRunningStatus);
  expect(running).toContain("Waiting for Grok.");
  expect(running).not.toContain("minutes left");
  const runningRewrite = buttonMarkup(running, "rewrite");
  expect(withoutClass(runningRewrite)).toContain("disabled");
  expect(runningRewrite).toContain(scriptActionDisabledSuffix);

  const start = renderToStaticMarkup(
    createElement(ScriptColumn, {
      text: "INT. ROOM",
      revision: "start",
      episodeId: "episode-1",
      rewritePhase: "start",
    }),
  );
  const again = buttonMarkup(start, "rewrite");
  expect(again).toContain("Rewrite");
  expect(withoutClass(again)).not.toContain("disabled");
  expect(start).toContain(rewriteEmptySentence);

  const recover = renderToStaticMarkup(
    createElement(ScriptColumn, {
      text: "INT. ROOM",
      revision: "recover",
      episodeId: "episode-1",
      rewritePhase: "recover",
      recoverJobId: "job-1",
    }),
  );
  expect(recover).toContain("Recover");
  expect(jobPollIntervalMs).toBe(3000);
  expect(rewriteConfirmCopy).toBe("Rewrite with Grok 4.7. xAI bills your Grok account.");
});

test("lock stays on the script column until the script is locked", () => {
  const open = renderToStaticMarkup(
    createElement(ScriptColumn, {
      text: "INT. ROOM",
      revision: "lock-open",
      episodeId: "episode-1",
      rewritePhase: "finished",
      scriptLocked: false,
    }),
  );
  const lock = buttonMarkup(open, "lock");
  expect(lock).toContain('data-script-action="lock"');
  expect(withoutClass(lock)).not.toContain("disabled");
  expect(open).not.toContain("Unlock");

  const empty = renderToStaticMarkup(
    createElement(ScriptColumn, {
      text: "",
      revision: "lock-empty",
      episodeId: "episode-1",
      rewritePhase: "finished",
      scriptLocked: false,
    }),
  );
  expect(empty).toContain(lockUnavailableName);
  expect(empty).toContain('data-saved-state="Saved"');

  const flagged = renderToStaticMarkup(
    createElement(ScriptColumn, {
      text: "INT. ROOM",
      revision: "lock-flag",
      episodeId: "episode-1",
      rewritePhase: "finished",
      scriptLocked: false,
      notice: reversalRepeatMessage("hidden identity") ?? "",
    }),
  );
  expect(flagged).toContain("Confirm and lock");

  const locked = renderToStaticMarkup(
    createElement(ScriptColumn, {
      text: "INT. ROOM",
      revision: "lock-closed",
      episodeId: "episode-1",
      rewritePhase: "blocked",
      scriptLocked: true,
    }),
  );
  expect(locked).toContain('data-script-action="unlock"');
  expect(locked).not.toContain('data-script-action="lock"');
  expect(locked).toContain("readOnly");
  expect(locked).not.toContain("data-lock-date");
  expect(locked).not.toContain(unlockWarning);

  const dated = renderToStaticMarkup(
    createElement(ScriptColumn, {
      text: "INT. ROOM",
      revision: "lock-dated",
      episodeId: "episode-1",
      rewritePhase: "blocked",
      scriptLocked: true,
      scriptLockedAt: "2026-12-03T15:04:05.000Z",
    }),
  );
  expect(dated).toContain("data-lock-date");
  expect(dated).toContain("Locked 3 Dec 2026");
  expect(dated).toContain("Unlock");
});

test("the raw bookmark redirects to the script and the editor still saves", () => {
  const raw = readFileSync("src/app/(studio)/episodes/[episodeId]/raw/page.tsx", "utf8");
  const script = readFileSync("src/app/(studio)/episodes/[episodeId]/script/page.tsx", "utf8");
  const column = readFileSync("src/components/script/ScriptColumn.tsx", "utf8");
  const copy = readFileSync("src/lib/script/column.ts", "utf8");

  expect(raw).toContain("redirect");
  expect(raw).toContain("/script");
  expect(raw).not.toContain("ScriptColumn");
  expect(script).toContain("ScriptColumn");
  expect(script).toContain("episode.script");
  expect(script).not.toContain("BeatPlan");
  expect(script).not.toContain("FactLedger");
  expect(column).toContain("setDraft(result.script)");
  expect(column).toContain("setSavedBaseline(result.script)");
  expect(column).toContain("result.notice");
  expect(column).toContain('setRewriteError("")');
  expect(column).toContain("rewriteConfirmCopy");

  const route = readFileSync("src/app/api/episodes/[episodeId]/script/route.ts", "utf8");
  expect(route).toContain("save_episode_script");
  expect(route).toContain("bannedWordReplacementNotice");

  for (const source of [raw, script, column, copy]) {
    expect(source).not.toContain("huobao");
    expect(source).not.toContain(".update(");
    expect(source).not.toContain(".insert(");
    expect(source).not.toContain("enqueue");
    expect(source).not.toMatch(/banned/i);
    expect(source).not.toContain("supabase");
  }
});
