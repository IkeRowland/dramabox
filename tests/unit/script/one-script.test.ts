import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { ScriptColumn } from "../../../src/components/script/ScriptColumn";
import { scriptGrokTimeoutMs } from "../../../src/lib/grok/client";
import { saveParsedRewrite } from "../../../src/lib/jobs/grok-context";
import { episodeRewritePrompt } from "../../../src/lib/script/professional-prompt";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const modelOutput = [
  "## S01 | INT · Room | Dusk",
  "Ada opens the door.",
  "---FACTS---",
  "motive | Ada | Ada wants the key. | S01 |",
].join("\n");

test("the column has no skip, length, beat, or facts, and the rewrite prompt names the head writer", async () => {
  const html = renderToStaticMarkup(
    createElement(ScriptColumn, {
      text: "## S01 | INT · Room | Dusk\nAda waits.",
      revision: "one",
      episodeId: "episode-1",
      rewritePhase: "start",
    }),
  );
  expect(html).toContain("Script");
  expect(html).toContain("Rewrite");
  expect(html).toContain("Lock");
  expect(html).toContain("characters");
  expect(html).not.toContain("Skip rewrite");
  expect(html).not.toContain("data-episode-length");
  expect(html).not.toContain("data-beat-list");
  expect(html).not.toContain("Accept beats");
  expect(html).not.toContain(">Facts<");

  const prompt = episodeRewritePrompt(
    "## S01 | INT · Room | Dusk\nAda waits.",
    "Mara counted the leaks.",
    {
      worldRules: "No one flies.",
      packBody: "Write in short lines.",
      facts: [
        {
          kind: "motive",
          subject: "Ada",
          statement: "Ada wants the key.",
          stillTrue: true,
        },
      ],
    },
  );
  expect(prompt).toContain("You are the head writer of a short-form drama studio.");
  expect(prompt).toContain("Source:\nMara counted the leaks.");
  expect(prompt).toContain("Current script:\n## S01 | INT · Room | Dusk");
  expect(prompt).toContain("Story rules:\nNo one flies.");
  expect(prompt).toContain("Write in short lines.");
  expect(prompt).toContain("Ada wants the key.");
  expect(prompt).not.toContain("docs/reference");

  const bare = episodeRewritePrompt("## S01 | INT · Room | Dusk", "   ");
  expect(bare).toContain("Source:\n## S01 | INT · Room | Dusk");
  expect(bare).not.toContain("Current script:");

  let saved = "old script";
  let replaced = false;
  const ok = await saveParsedRewrite(modelOutput, {
    replaceFacts: async (facts) => {
      replaced = true;
      expect(facts).toEqual([
        {
          kind: "motive",
          subject: "Ada",
          statement: "Ada wants the key.",
          fromScene: "S01",
          untilScene: null,
        },
      ]);
      return true;
    },
    saveScript: async (script) => {
      saved = script;
      return true;
    },
  });
  expect(ok).toBe(true);
  expect(replaced).toBe(true);
  expect(saved).toContain("## S01 | INT · Room | Dusk");
  expect(saved).not.toContain("---FACTS---");
  expect(saved).not.toContain("Ada wants the key.");

  let untouched = "kept";
  const refused = await saveParsedRewrite("Ada waits in the room.", {
    replaceFacts: async () => {
      throw new Error("facts should stay");
    },
    saveScript: async (script) => {
      untouched = script;
      return true;
    },
  });
  expect(refused).toBe(false);
  expect(untouched).toBe("kept");

  expect(scriptGrokTimeoutMs).toBe(720000);
  const spawn = readFileSync("src/lib/jobs/spawn-submit.ts", "utf8");
  expect(spawn).toContain("scriptGrokTimeoutMs");
  expect(spawn).toContain('job.stage === "rewrite"');
  const context = readFileSync("src/lib/jobs/grok-context.ts", "utf8");
  expect(context).toContain("episodeRewritePrompt");
  expect(context).toContain("parseProfessionalScript");
  expect(context).not.toContain("docs/reference");
});
