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
