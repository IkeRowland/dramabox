import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ScriptColumn } from "../../../src/components/script/ScriptColumn";
import {
  characterCount,
  characterCountLabel,
  columnPlaceholder,
  columnTitle,
  rawEmptyStatus,
  rawPlaceholder,
  rewriteEmptySentence,
  scriptActionDisabledName,
  scriptActionDisabledSuffix,
  showRawEmptyStatus,
} from "../../../src/lib/script/column";
import { stageBlocks } from "../../../src/components/studio/stage-blocks";

test("script column copy matches the script surfaces", () => {
  expect(columnTitle("raw")).toBe("Raw content");
  expect(columnTitle("rewrite")).toBe("AI rewrite");
  expect(columnPlaceholder("raw")).toBe(rawPlaceholder);
  expect(columnPlaceholder("rewrite")).toBe(rewriteEmptySentence);
  expect(rawPlaceholder).toBe("Paste a novel, an outline, or shot notes.");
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

test("disabled rewrite actions keep a reason in the accessible name", () => {
  expect(scriptActionDisabledName("Skip rewrite")).toBe(
    `Skip rewrite${scriptActionDisabledSuffix}`,
  );
  expect(scriptActionDisabledName("Rewrite again")).toContain("unavailable until a rewrite can run");
});

test("raw column shows stored text, the count, and disabled rewrite actions", () => {
  const html = renderToStaticMarkup(
    createElement(ScriptColumn, { mode: "raw", text: "Hello draft", revision: "stored" }),
  );
  expect(html).toContain("Raw content");
  expect(html).toContain("Hello draft");
  expect(html).toContain("11 characters");
  expect(html).toContain("Skip rewrite");
  expect(html).toContain("Rewrite again");
  expect(html).toContain(scriptActionDisabledSuffix.trim());
  expect(html).toContain("disabled");
  expect(html).not.toContain(rawEmptyStatus);
  expect(html).not.toContain("huobao");
});

test("empty raw keeps the placeholder and the empty status", () => {
  const html = renderToStaticMarkup(
    createElement(ScriptColumn, { mode: "raw", text: "", revision: "empty" }),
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
      { mode: "rewrite", text: "", revision: "blocked" },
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
});

test("rewrite shows an existing script and does not invent a block", () => {
  const html = renderToStaticMarkup(
    createElement(ScriptColumn, { mode: "rewrite", text: "INT. ROOM", revision: "script" }),
  );
  expect(html).toContain("INT. ROOM");
  expect(html).toContain("9 characters");
  expect(html).not.toContain(`>${rewriteEmptySentence}<`);
  expect(html).not.toContain(stageBlocks.rewrite.reason);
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

  for (const source of [raw, script, column, copy]) {
    expect(source).not.toContain("huobao");
    expect(source).not.toContain(".update(");
    expect(source).not.toContain(".insert(");
    expect(source).not.toContain("enqueue");
    expect(source).not.toMatch(/banned/i);
    expect(source).not.toContain("supabase");
  }
});
