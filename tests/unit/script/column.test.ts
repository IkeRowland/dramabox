import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { ScriptColumn } from "../../../src/components/script/ScriptColumn";
import type { Fact } from "../../../src/lib/domain/fact";
import { lockUnavailableName, reversalRepeatMessage } from "../../../src/lib/script/lock-script";
import {
  characterCount,
  characterCountLabel,
  columnPlaceholder,
  columnTitle,
  rawAutosaveDelayMs,
  rawEmptyStatus,
  rawPlaceholder,
  rawSavedStateWord,
  rewriteEmptySentence,
  rewriteRunningStatus,
  scriptActionDisabledName,
  scriptActionDisabledSuffix,
  showRawEmptyStatus,
  skipRewriteCopiedStatus,
  skipRewriteEnabled,
  startRewriteLabel,
} from "../../../src/lib/script/column";
import { uploadHelp, uploadLabel } from "../../../src/lib/script/upload";
import { stageBlocks } from "../../../src/components/studio/stage-blocks";
import { jobPollIntervalMs } from "../../../src/lib/studio/frame";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

test("script column copy matches the script surfaces", () => {
  expect(columnTitle("raw")).toBe("Raw content");
  expect(columnTitle("rewrite")).toBe("AI rewrite");
  expect(columnPlaceholder("raw")).toBe(rawPlaceholder);
  expect(columnPlaceholder("rewrite")).toBe(rewriteEmptySentence);
  expect(rawPlaceholder).toBe("Paste or upload a novel, an outline, or shot notes.");
  expect(rewriteEmptySentence).toBe("The rewrite turns this draft into a shooting script.");
  expect(rawEmptyStatus).toBe("Raw content has no text yet.");
});

test("character count follows the text in the well", () => {
  expect(characterCount("")).toBe(0);
  expect(characterCount("Hello draft")).toBe(11);
  expect(characterCount("a😀")).toBe(2);
  expect(characterCountLabel("")).toBe("0 characters");
  expect(characterCountLabel("A")).toBe("1 character");
  expect(characterCountLabel("Hello draft")).toBe("11 characters");
  expect(showRawEmptyStatus("")).toBe(true);
  expect(showRawEmptyStatus("   ")).toBe(true);
  expect(showRawEmptyStatus("Scene 1")).toBe(false);
});

test("raw autosave uses the saved-state words and an 800ms delay", () => {
  expect(rawAutosaveDelayMs).toBe(800);
  expect(rawSavedStateWord({ draft: "Hello", savedRawText: "Hello", inFlight: true })).toBe("Saving");
  expect(rawSavedStateWord({ draft: "Hello", savedRawText: "Hello", inFlight: false })).toBe("Saved");
  expect(rawSavedStateWord({ draft: "Hello!", savedRawText: "Hello", inFlight: false })).toBe(
    "Unsaved",
  );
  expect(skipRewriteEnabled({ savedState: "Saving", savedRawText: "Hello" })).toBe(false);
  expect(skipRewriteEnabled({ savedState: "Unsaved", savedRawText: "Hello" })).toBe(false);
  expect(skipRewriteEnabled({ savedState: "Saved", savedRawText: "Hello" })).toBe(true);
  expect(skipRewriteEnabled({ savedState: "Saved", savedRawText: "" })).toBe(false);
  expect(skipRewriteEnabled({ savedState: "Saved", savedRawText: "   " })).toBe(false);
  expect(skipRewriteCopiedStatus).toBe("Raw text was copied into the script.");
});

test("skip copies raw text and the skip path has no shooting-script heading", () => {
  expect(skipRewriteCopiedStatus).toBe("Raw text was copied into the script.");
  const route = readFileSync("src/app/api/episodes/[episodeId]/script/route.ts", "utf8");
  const copy = readFileSync("src/lib/script/column.ts", "utf8");
  expect(route).not.toContain("rewritePrompt");
  expect(route).not.toContain("## S01");
  expect(copy).not.toContain("## S01");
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

test("skip rewrite is enabled only for saved non-blank raw text and shows the copied sentence", () => {
  const saved = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "raw",
      text: "Hello draft",
      revision: "saved",
      episodeId: "episode-1",
      notice: skipRewriteCopiedStatus,
    }),
  );
  const skip = buttonMarkup(saved, "skip-rewrite");
  const again = buttonMarkup(saved, "rewrite-again");
  expect(saved).toContain(skipRewriteCopiedStatus);
  expect(saved).toContain('role="status"');
  expect(saved).toContain('data-saved-state="Saved"');
  expect(withoutClass(skip)).not.toContain("disabled");
  expect(skip).not.toContain(scriptActionDisabledSuffix);
  expect(withoutClass(again)).toContain("disabled");
  expect(again).toContain(scriptActionDisabledSuffix);

  const quiet = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "raw",
      text: "Hello draft",
      revision: "quiet",
      episodeId: "episode-1",
    }),
  );
  expect(quiet).not.toContain(skipRewriteCopiedStatus);

  const blank = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "raw",
      text: "   ",
      revision: "blank",
      episodeId: "episode-1",
    }),
  );
  expect(withoutClass(buttonMarkup(blank, "skip-rewrite"))).toContain("disabled");
  expect(blank).toContain('data-saved-state="Saved"');
});

test("disabled rewrite actions keep a reason in the accessible name", () => {
  expect(scriptActionDisabledName("Skip rewrite")).toBe(
    `Skip rewrite${scriptActionDisabledSuffix}`,
  );
  expect(scriptActionDisabledName("Rewrite again")).toContain("unavailable until a rewrite can run");
});

test("raw column shows stored text, the count, and disabled rewrite actions", () => {
  const html = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "raw",
      text: "Hello draft",
      revision: "stored",
      episodeId: "episode-1",
    }),
  );
  expect(html).toContain("Raw content");
  expect(html).toContain("Hello draft");
  expect(html).toContain("11 characters");
  expect(html).toContain("Skip rewrite");
  expect(html).toContain("Rewrite again");
  expect(html).toContain(uploadLabel);
  expect(html).toContain(uploadHelp);
  expect(html).toContain('data-script-action="upload"');
  expect(html).toContain('type="file"');
  expect(html).toContain(".pdf");
  expect(html).toContain(".epub");
  expect(html).toContain(scriptActionDisabledSuffix.trim());
  expect(html).toContain("disabled");
  expect(html).not.toContain(rawEmptyStatus);
  expect(html).not.toContain("No facts yet.");
  expect(html).not.toContain("huobao");
});

test("empty raw keeps the placeholder and the empty status", () => {
  const html = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "raw",
      text: "",
      revision: "empty",
      episodeId: "episode-1",
    }),
  );
  expect(html).toContain(rawPlaceholder);
  expect(html).toContain(rawEmptyStatus);
  expect(html).toContain("0 characters");
  expect(html).toContain('data-script-column="raw"');
});

test("blocked rewrite keeps the column, the empty sentence, and the link back", () => {
  const html = renderToStaticMarkup(
    createElement(
      ScriptColumn,
      { mode: "rewrite", text: "", revision: "blocked", episodeId: "episode-1", rewritePhase: "blocked" },
      createElement("a", { href: "/episodes/ep/raw" }, stageBlocks.rewrite.linkLabel),
    ),
  );
  expect(html).toContain("AI rewrite");
  expect(html).toContain(rewriteEmptySentence);
  expect(html).toContain(stageBlocks.rewrite.linkLabel);
  expect(html).toContain('href="/episodes/ep/raw"');
  expect(html).toContain("Skip rewrite");
  expect(html).toContain("disabled");
  expect(html).not.toContain(rawEmptyStatus);
  expect(html).not.toContain('data-script-action="upload"');
});

test("rewrite shows an existing script and does not invent a block", () => {
  const html = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "rewrite",
      text: "INT. ROOM",
      revision: "script",
      episodeId: "episode-1",
      rewritePhase: "finished",
      targetSeconds: 90,
      beatsAccepted: true,
      beats: [{ position: 1, body: "Ada opens the door." }],
    }),
  );
  expect(html).toContain("INT. ROOM");
  expect(html).toContain("9 characters");
  expect(html).toContain("Saved");
  expect(html).toContain('data-saved-state="Saved"');
  const again = buttonMarkup(html, "rewrite-again");
  expect(again).toContain("Rewrite again");
  expect(withoutClass(again)).not.toContain("disabled");
  expect(again).not.toContain(scriptActionDisabledSuffix);
  expect(html).not.toContain(startRewriteLabel);
  expect(html).not.toContain(`>${rewriteEmptySentence}<`);
  expect(html).not.toContain(stageBlocks.rewrite.reason);
  expect(html).not.toContain("Replaced the banned word");
  expect(html).toContain("Saved");
});

test("a rewrite column shows a stored fact", () => {
  const ada: Fact = {
    id: "11111111-1111-4111-8111-111111111111",
    episodeId: "episode-1",
    kind: "motive",
    subject: "Ada",
    statement: "Ada wants the key.",
    stillTrue: true,
    sourceEpisodeId: "episode-1",
    fromScene: "S01",
    untilScene: null,
  };
  const html = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "rewrite",
      text: "INT. ROOM",
      revision: "fact",
      episodeId: "episode-1",
      rewritePhase: "finished",
      facts: [ada],
    }),
  );
  expect(html).toContain("Ada");
  expect(html).toContain("Ada wants the key.");
});

test("script routes paint the column and do not write the episode", () => {
  const raw = readFileSync("src/app/(studio)/episodes/[episodeId]/raw/page.tsx", "utf8");
  const script = readFileSync("src/app/(studio)/episodes/[episodeId]/script/page.tsx", "utf8");
  const column = readFileSync("src/components/script/ScriptColumn.tsx", "utf8");
  const copy = readFileSync("src/lib/script/column.ts", "utf8");

  expect(raw).toContain("ScriptColumn");
  expect(raw).toContain("loaded.episode.rawText");
  expect(script).toContain("ScriptColumn");
  expect(script).toContain("episode.script");
  expect(script).toContain("BlockedRow");
  expect(script).toContain("isStageBlocked");
  expect(script).toContain("loadEpisodeFacts");
  expect(script).toContain("scriptLocked");

  for (const source of [raw, script, column, copy]) {
    expect(source).not.toContain("huobao");
    expect(source).not.toContain(".update(");
    expect(source).not.toContain(".insert(");
    expect(source).not.toContain("enqueue");
    expect(source).not.toMatch(/banned/i);
    expect(source).not.toContain("supabase");
  }
});

test("rewrite phases show one running sentence, Start Rewrite, or Recover", () => {
  const running = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "rewrite",
      text: "INT. ROOM",
      revision: "running",
      episodeId: "episode-1",
      rewritePhase: "running",
    }),
  );
  expect(running).toContain(rewriteRunningStatus);
  expect(running).not.toContain(startRewriteLabel);
  const runningAgain = buttonMarkup(running, "rewrite-again");
  expect(withoutClass(runningAgain)).toContain("disabled");
  expect(runningAgain).toContain(scriptActionDisabledSuffix);

  const start = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "rewrite",
      text: "INT. ROOM",
      revision: "start",
      episodeId: "episode-1",
      rewritePhase: "start",
    }),
  );
  expect(start).toContain(startRewriteLabel);
  const again = buttonMarkup(start, "rewrite-again");
  expect(again).toContain("Rewrite again");
  expect(withoutClass(again)).toContain("disabled");
  expect(again).toContain(scriptActionDisabledSuffix);

  const recover = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "rewrite",
      text: "INT. ROOM",
      revision: "recover",
      episodeId: "episode-1",
      rewritePhase: "recover",
      recoverJobId: "job-1",
    }),
  );
  expect(recover).toContain("Recover");
  expect(recover).not.toContain(startRewriteLabel);
  expect(jobPollIntervalMs).toBe(3000);
});

test("lock stays on the rewrite column until the script is locked", () => {
  const open = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "rewrite",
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
      mode: "rewrite",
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
      mode: "rewrite",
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
      mode: "rewrite",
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

  const dated = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "rewrite",
      text: "INT. ROOM",
      revision: "lock-dated",
      episodeId: "episode-1",
      rewritePhase: "blocked",
      scriptLocked: true,
      scriptLockedAt: "2026-12-03T15:04:05.000Z",
    }),
  );
  expect(dated).toContain('data-lock-date');
  expect(dated).toContain("Locked 3 Dec 2026");
});

test("script save shows the returned notice and leaves a refusal unsaved", () => {
  const column = readFileSync("src/components/script/ScriptColumn.tsx", "utf8");
  const route = readFileSync("src/app/api/episodes/[episodeId]/script/route.ts", "utf8");
  expect(column).toContain("setDraft(result.script)");
  expect(column).toContain("setSavedBaseline(result.script)");
  expect(column).toContain("result.notice");
  expect(column).toContain('setRewriteError("")');
  expect(route).toContain("save_episode_script");
  expect(route).toContain("bannedWordReplacementNotice");
});
