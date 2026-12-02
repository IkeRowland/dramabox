import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { FactLedger } from "../../../src/components/script/FactLedger";
import type { Fact } from "../../../src/lib/domain/fact";

const ada: Fact = {
  id: "11111111-1111-4111-8111-111111111111",
  episodeId: "22222222-2222-4222-8222-222222222222",
  kind: "motive",
  subject: "Ada",
  statement: "Ada wants the key.",
  stillTrue: true,
  sourceEpisodeId: "22222222-2222-4222-8222-222222222222",
};

test("an empty ledger names Facts and says there are none yet", () => {
  const html = renderToStaticMarkup(
    createElement(FactLedger, {
      episodeId: "22222222-2222-4222-8222-222222222222",
      facts: [],
      contradiction: null,
    }),
  );
  expect(html).toContain("Facts");
  expect(html).toContain("No facts yet.");
});

test("a motive row shows the subject and the statement", () => {
  const html = renderToStaticMarkup(
    createElement(FactLedger, {
      episodeId: ada.episodeId,
      facts: [ada],
      contradiction: null,
    }),
  );
  expect(html).toContain("Ada");
  expect(html).toContain("Ada wants the key.");
});

test("a contradiction sentence stays beside the stored statement", () => {
  const html = renderToStaticMarkup(
    createElement(FactLedger, {
      episodeId: ada.episodeId,
      facts: [ada],
      contradiction: { subject: "Ada", statement: "Ada wants the key." },
    }),
  );
  expect(html).toContain(
    "This rewrite contradicts Ada: Ada wants the key. The fact was not changed.",
  );
  expect(html).toContain("Ada wants the key.");
});

const earlierEpisodeId = "33333333-3333-4333-8333-333333333333";

test("an inherited fact names the earlier episode and keeps the statement", () => {
  const html = renderToStaticMarkup(
    createElement(FactLedger, {
      episodeId: ada.episodeId,
      facts: [{ ...ada, sourceEpisodeId: earlierEpisodeId }],
      contradiction: null,
      sourceTitles: { [earlierEpisodeId]: "Episode 1" },
    }),
  );
  expect(html).toContain("From Episode 1");
  expect(html).toContain("Ada wants the key.");
});

test("a fact from this episode does not name a source", () => {
  const html = renderToStaticMarkup(
    createElement(FactLedger, {
      episodeId: ada.episodeId,
      facts: [ada],
      contradiction: null,
      sourceTitles: { [ada.sourceEpisodeId]: "Episode 1" },
    }),
  );
  expect(html).not.toContain("From");
  expect(html).toContain("Ada wants the key.");
});

test("a missing source title says the fact came from an earlier episode", () => {
  const html = renderToStaticMarkup(
    createElement(FactLedger, {
      episodeId: ada.episodeId,
      facts: [{ ...ada, sourceEpisodeId: earlierEpisodeId }],
      contradiction: null,
    }),
  );
  expect(html).toContain("From an earlier episode");
  expect(html).not.toContain(earlierEpisodeId);
});

test("the script page loads source titles and the column does not write", () => {
  const raw = readFileSync("src/app/(studio)/episodes/[episodeId]/raw/page.tsx", "utf8");
  const script = readFileSync("src/app/(studio)/episodes/[episodeId]/script/page.tsx", "utf8");
  const column = readFileSync("src/components/script/ScriptColumn.tsx", "utf8");
  const copy = readFileSync("src/lib/script/column.ts", "utf8");

  expect(script).toContain("loadFactSourceTitles");
  expect(raw).not.toContain("loadFactSourceTitles");

  for (const source of [raw, script, column, copy]) {
    expect(source).not.toContain("huobao");
    expect(source).not.toContain(".update(");
    expect(source).not.toContain(".insert(");
    expect(source).not.toContain("enqueue");
    expect(source).not.toContain("supabase");
    expect(source).not.toMatch(/banned/i);
  }
});
