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
  fromScene: "S01",
  untilScene: null,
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

test("a motive row shows the subject, the type, and both ends of the span", () => {
  const html = renderToStaticMarkup(
    createElement(FactLedger, {
      episodeId: ada.episodeId,
      facts: [ada],
      contradiction: null,
    }),
  );
  expect(html).toContain("Ada");
  expect(html).toContain("Motive");
  expect(html).toContain("Span S01");
  expect(html).toContain("From scene");
  expect(html).toContain("Until scene");
  expect(html).toContain("Ada wants the key.");
});

test("two wardrobe spans show the subject, the type, and each end", () => {
  const dry: Fact = {
    ...ada,
    id: "44444444-4444-4444-8444-444444444444",
    kind: "wardrobe",
    subject: "Ada",
    statement: "The coat is dry.",
    stillTrue: false,
    fromScene: "S01",
    untilScene: "S03",
  };
  const wet: Fact = {
    ...ada,
    id: "55555555-5555-4555-8555-555555555555",
    kind: "wardrobe",
    subject: "Ada",
    statement: "The coat is wet.",
    stillTrue: true,
    fromScene: "S04",
    untilScene: null,
  };
  const html = renderToStaticMarkup(
    createElement(FactLedger, {
      episodeId: ada.episodeId,
      facts: [dry, wet],
      contradiction: null,
    }),
  );
  expect(html).toContain("Ada");
  expect(html).toContain("Wardrobe");
  expect(html).toContain("Span S01 until S03");
  expect(html).toContain("Span S04");
  expect(html).toContain("The coat is dry.");
  expect(html).toContain("The coat is wet.");
  expect(html).toContain('value="S01"');
  expect(html).toContain('value="S03"');
  expect(html).toContain('value="S04"');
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
  expect(html).not.toContain("From Episode");
  expect(html).not.toContain("From an earlier episode");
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

  expect(script).not.toContain("loadFactSourceTitles");
  expect(script).not.toContain("FactLedger");
  expect(raw).toContain("redirect(`/episodes/${episodeId}/script`)");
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
