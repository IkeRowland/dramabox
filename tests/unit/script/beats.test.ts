import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { ScriptColumn } from "../../../src/components/script/ScriptColumn";
import { rewritePrompt } from "../../../src/lib/facts/rewrite-prompt";
import { buildBeatPrompt } from "../../../src/lib/prompts/build";
import {
  acceptBeatsEnabled,
  beatsFromModelOutput,
  beatsStoredOnSkip,
  parseBeatQuote,
  parseBeatWrite,
  rewritePlanReady,
} from "../../../src/lib/script/beats";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const acceptedBeat = [{ position: 1, body: "Ada opens the door." }];

function buttonMarkup(html: string, action: string): string {
  const matched = html.match(
    new RegExp(`<button\\b(?=[^>]*data-script-action="${action}")[^>]*>[\\s\\S]*?</button>`),
  );
  return matched?.[0] ?? "";
}

function withoutClass(tag: string): string {
  return tag.replace(/\sclass="[^"]*"/g, "");
}

test("the length and the beats are stored for the caller's organization", () => {
  const sql = readFileSync(
    "supabase/migrations/20261204110000_episode_length_and_beats.sql",
    "utf8",
  );
  expect(sql).toContain("add column target_seconds integer");
  expect(sql).toContain("add column beats_accepted_at timestamptz");
  expect(sql).toContain("create table public.episode_beats");
  expect(sql).toContain("episode_id uuid not null");
  expect(sql).toContain("position integer not null");
  expect(sql).toContain("body text not null");
  expect(sql).toContain("alter table public.episode_beats enable row level security");
  expect(sql).toContain("organization_id in (select private.caller_organization_ids())");
  expect(sql).toContain("beats_accepted_at = null");
  expect(sql).toContain("raise exception 'beats_not_accepted'");
  expect(sql).not.toMatch(/\bscript\s*=/);
  expect(sql).not.toContain("insert_job");
});

test("accept waits for a saved length and a saved beat, and rewrite waits for acceptance", () => {
  expect(acceptBeatsEnabled({ targetSeconds: null, beats: acceptedBeat, dirty: false })).toBe(false);
  expect(acceptBeatsEnabled({ targetSeconds: 90, beats: [], dirty: false })).toBe(false);
  expect(acceptBeatsEnabled({ targetSeconds: 90, beats: acceptedBeat, dirty: true })).toBe(false);
  expect(acceptBeatsEnabled({ targetSeconds: 90, beats: acceptedBeat, dirty: false })).toBe(true);
  expect(
    rewritePlanReady({ targetSeconds: 90, beatsAccepted: false, beats: acceptedBeat }),
  ).toBe(false);
  expect(rewritePlanReady({ targetSeconds: null, beatsAccepted: true, beats: acceptedBeat })).toBe(
    false,
  );
  expect(
    rewritePlanReady({ targetSeconds: 90, beatsAccepted: true, beats: acceptedBeat }),
  ).toBe(true);
  expect(parseBeatWrite({ targetSeconds: 90 })).toEqual({
    ok: true,
    write: { kind: "length", targetSeconds: 90 },
  });
  expect(parseBeatWrite({ beats: ["Ada opens the door."] }).ok).toBe(true);
  expect(parseBeatWrite({ accept: true })).toEqual({ ok: true, write: { kind: "accept" } });
  expect(parseBeatWrite({ targetSeconds: 0 }).ok).toBe(false);
});

test("the script column shows the length and the beats above the editor", () => {
  const open = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "rewrite",
      text: "INT. ROOM",
      revision: "plan-open",
      episodeId: "episode-1",
      rewritePhase: "finished",
      targetSeconds: 90,
      beats: acceptedBeat,
    }),
  );
  const lengthAt = open.indexOf("data-episode-length");
  const editorAt = open.indexOf("<textarea");
  expect(lengthAt).toBeGreaterThan(-1);
  expect(open).toContain("data-beat-list");
  expect(open).toContain("Ada opens the door.");
  expect(open).toContain("Accept beats");
  expect(lengthAt).toBeLessThan(editorAt);
  expect(withoutClass(buttonMarkup(open, "accept-beats"))).not.toContain("disabled");
  expect(withoutClass(buttonMarkup(open, "rewrite-again"))).toContain("disabled");
  expect(buttonMarkup(open, "rewrite-again")).toContain("until the beats are accepted");

  const bare = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "rewrite",
      text: "INT. ROOM",
      revision: "plan-bare",
      episodeId: "episode-1",
      rewritePhase: "finished",
    }),
  );
  expect(withoutClass(buttonMarkup(bare, "accept-beats"))).toContain("disabled");
  expect(bare).toContain('data-episode-length');

  const raw = renderToStaticMarkup(
    createElement(ScriptColumn, {
      mode: "raw",
      text: "Hello draft",
      revision: "plan-raw",
      episodeId: "episode-1",
    }),
  );
  expect(withoutClass(buttonMarkup(raw, "skip-rewrite"))).not.toContain("disabled");
  expect(raw).toContain("data-episode-length");
});

test("the project card reads target seconds for the duration", () => {
  const page = readFileSync("src/app/(studio)/(chrome)/projects/[projectId]/page.tsx", "utf8");
  expect(page).toContain("target_seconds");
  expect(page).toContain("durationFromTargetSeconds");
});

const varyLengthLine =
  "Scenes may be short or long. Together they play for about the stated length. Add no beat the list does not contain.";

test("a faked model stores the target, refuses rewrite before accept, and the prompt keeps that beat", () => {
  const outputText = "Beat: Ada opens the door.\n## S01 | INT · Room | Dusk\nBeat:\n";
  const stored = {
    targetSeconds: 90,
    beats: beatsFromModelOutput(outputText),
    acceptedAt: null as string | null,
  };
  expect(stored.targetSeconds).toBe(90);
  expect(stored.beats).toEqual(["Ada opens the door."]);
  expect(
    rewritePlanReady({
      targetSeconds: stored.targetSeconds,
      beatsAccepted: stored.acceptedAt !== null,
      beats: stored.beats.map((body) => ({ body })),
    }),
  ).toBe(false);

  const prompt = rewritePrompt("Once upon a time.", [], null, {
    targetSeconds: stored.targetSeconds,
    beats: stored.beats,
  });
  expect(prompt).toContain("Length: 90");
  expect(prompt).toContain("Beat: Ada opens the door.");
  expect(prompt).toContain(varyLengthLine);
  expect(prompt).not.toContain("Each scene plays for about 30 to 60 seconds.");
  expect(prompt).toContain("Once upon a time.");

  expect(beatsStoredOnSkip()).toEqual([]);
  const route = readFileSync("src/app/api/episodes/[episodeId]/script/route.ts", "utf8");
  const copy = readFileSync("supabase/migrations/20261201170000_save_episode_raw_text.sql", "utf8");
  expect(route).toContain("copy_raw_text_to_script");
  expect(route).not.toContain("episode_beats");
  expect(copy).not.toContain("episode_beats");
  expect(parseBeatQuote({})).toEqual({ ok: true });
  expect(parseBeatQuote({ outputText: "Beat: Ada opens the door." }).ok).toBe(false);
  expect(parseBeatWrite({ outputText: "Beat: Ada opens the door." })).toEqual({
    ok: true,
    write: { kind: "apply", outputText: "Beat: Ada opens the door." },
  });
});

test("the beat prompt is the stated lines plus length and raw text", () => {
  const prompt = buildBeatPrompt("Once upon a time.", 90);
  expect(prompt.startsWith("Turn the raw text into beats.\n")).toBe(true);
  expect(prompt).toContain("One beat is one action the viewer can see.");
  expect(prompt).toContain("Beats are not equal length. A short beat may follow a long one.");
  expect(prompt).toContain("Write no scene heading, no camera, and no line of dialogue.");
  expect(prompt).toContain("Add no event the raw text does not contain.");
  expect(prompt).toContain("The episode plays for about the stated length.");
  expect(prompt).toContain("Return only Beat: lines, in order.");
  expect(prompt).toContain("\n\nLength: 90\n\nRaw: Once upon a time.");
  const source = readFileSync("src/lib/prompts/build.ts", "utf8");
  const start = source.indexOf("export function buildBeatPrompt");
  expect(start).toBeGreaterThan(-1);
  expect(source.slice(start)).not.toContain("readFile");
  expect(source.slice(start)).not.toContain("docs/reference");

  const plan = readFileSync("supabase/migrations/20261204120000_plan_beats.sql", "utf8");
  expect(plan).toContain("create function public.enqueue_beats");
  expect(plan).toContain("perform public.ledger_hold");
  expect(plan).toContain("'beats'");
  expect(plan).toContain("raise exception 'length_unset'");
  expect(plan.indexOf("raise exception 'length_unset'")).toBeLessThan(plan.indexOf("perform public.ledger_hold"));
  expect(plan).toContain("return public.save_episode_beats");
  expect(plan).toContain("^Beat:");
  expect(plan).not.toContain("insert_job");
  expect(plan).not.toMatch(/\bscript\s*=/);
});
