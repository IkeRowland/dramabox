import { expect, test, vi } from "vitest";
import { grokText, scriptGrokTimeoutMs } from "../../../src/lib/grok/client";
import {
  episodePlanPrompt,
  locateEpisodeSlices,
  parseEpisodePlan,
  parseProfessionalScript,
  professionalScriptPrompt,
  splitMarkedSource,
} from "../../../src/lib/script/professional-prompt";

test("the professional prompt states the studio rules and the source", () => {
  const prompt = professionalScriptPrompt("Once upon a time.");
  const empty = professionalScriptPrompt("Once upon a time.", {
    worldRules: "  ",
    packBody: "",
    facts: [],
  });
  expect(empty).toBe(prompt);
  expect(prompt.startsWith("You are the head writer of a short-form drama studio.")).toBe(true);
  expect(prompt).toContain("## S01 | INT · Location | Dusk");
  expect(prompt).toContain("Write no shot size, no lens, no angle, and no camera move.");
  expect(prompt).toContain("Add no character, place, reversal, humiliation, or rescue");
  expect(prompt).toContain("CharacterName: (state) line");
  expect(prompt).toContain("---FACTS---");
  expect(prompt).not.toContain("Story rules:");
  expect(prompt).not.toContain("Still true");
  expect(prompt).not.toContain("30 to 60 seconds");
  expect(prompt.endsWith("Source:\nOnce upon a time.")).toBe(true);
});

test("story rules, the prompt pack, and still-true facts sit before the source", () => {
  const prompt = professionalScriptPrompt("Once upon a time.", {
    worldRules: "The father is never seen.",
    packBody: "Write in short lines.",
    facts: [
      { kind: "wardrobe", subject: "Ada", statement: "a red coat", stillTrue: true },
      { kind: "event", subject: "Bob", statement: "Bob left.", stillTrue: false },
    ],
  });
  const rulesAt = prompt.indexOf("Story rules:\nThe father is never seen.");
  const packAt = prompt.indexOf("Write in short lines.");
  const factsAt = prompt.indexOf("Still true, do not contradict:\nFact: wardrobe: Ada: a red coat");
  const sourceAt = prompt.indexOf("Source:\nOnce upon a time.");
  expect(rulesAt).toBeGreaterThan(0);
  expect(packAt).toBeGreaterThan(rulesAt);
  expect(factsAt).toBeGreaterThan(packAt);
  expect(sourceAt).toBeGreaterThan(factsAt);
  expect(prompt).toContain("Do not break a story rule. Do not copy these rules into a visual style.");
  expect(prompt).not.toContain("Bob left.");
});

test("a source with Episode 1 and Episode 2 returns two slices and does not need a plan", () => {
  const slices = splitMarkedSource("episode 1\nAda opens the gate.\n\nEPISODE 2\nThe gate shuts.\n");
  expect(slices).toEqual([
    { title: "Episode 1", text: "episode 1\nAda opens the gate.\n\n" },
    { title: "Episode 2", text: "EPISODE 2\nThe gate shuts.\n" },
  ]);
});

test("Chapter One and Episode 2: The gate are headings", () => {
  const slices = splitMarkedSource("Chapter One\nDawn.\nEpisode 2: The gate\nNight.\n");
  expect(slices).toEqual([
    { title: "Episode 1", text: "Chapter One\nDawn.\n" },
    { title: "The gate", text: "Episode 2: The gate\nNight.\n" },
  ]);
});

test("fewer than two headings returns null", () => {
  expect(splitMarkedSource("Episode 1\nOnly this.\n")).toBeNull();
  expect(splitMarkedSource("A novel with no headings.")).toBeNull();
});

test("the plan prompt asks for unique slices and keeps chapter breaks", () => {
  const prompt = episodePlanPrompt("Dawn at the gate.");
  expect(prompt).toContain('{"episodes":[{"title":"...","start":"...","end":"..."}]}');
  expect(prompt).toContain("exact substrings copied from the source, long enough to occur once");
  expect(prompt).toContain("This source is a novel.");
  expect(prompt).toContain("Do not start a new episode only because the room changes.");
  expect(prompt).toContain("Keep the source's own chapter breaks when they exist.");
  expect(prompt).toContain("at least two episodes and at most 40");
  expect(prompt.endsWith("Source:\nDawn at the gate.")).toBe(true);
});

test("a plan that is not JSON returns plan_unreadable", () => {
  expect(parseEpisodePlan("not json")).toEqual({ ok: false, code: "plan_unreadable" });
  expect(parseEpisodePlan('{"episodes":[]}')).toEqual({ ok: false, code: "plan_unreadable" });
});

test("a readable plan locates each slice from its start through its end", () => {
  const source = "Dawn at the gate. Night in the hall.";
  const plan = parseEpisodePlan(
    JSON.stringify({
      episodes: [
        { title: "Dawn", start: "Dawn at the gate.", end: "gate." },
        { title: "Night", start: "Night in the hall.", end: "hall." },
      ],
    }),
  );
  expect(plan.ok).toBe(true);
  if (!plan.ok) return;
  expect(locateEpisodeSlices(source, plan.episodes)).toEqual({
    ok: true,
    slices: [
      { title: "Dawn", text: "Dawn at the gate." },
      { title: "Night", text: "Night in the hall." },
    ],
  });
});

test("a plan whose start is absent returns plan_unreadable", () => {
  const result = locateEpisodeSlices("Ada opens the gate.", [
    { title: "Open", start: "not in the source", end: "gate." },
  ]);
  expect(result).toEqual({ ok: false, code: "plan_unreadable" });
  expect(result).not.toHaveProperty("slices");
});

test("an overlapping plan returns plan_unreadable and no slices", () => {
  const source = "Dawn at the gate. Night in the hall.";
  const result = locateEpisodeSlices(source, [
    { title: "Dawn", start: "Dawn at the gate.", end: "Night in the hall." },
    { title: "Night", start: "Night in the hall.", end: "hall." },
  ]);
  expect(result).toEqual({ ok: false, code: "plan_unreadable" });
  expect(result).not.toHaveProperty("slices");
});

test("a write result with one S01 scene and one wardrobe line parses", () => {
  const script = "## S01 | INT · Room | Dusk\nAda lifts the coat.";
  const output = `${script}\n---FACTS---\nwardrobe | Ada | a red coat | S01 |`;
  expect(parseProfessionalScript(output)).toEqual({
    ok: true,
    script,
    facts: [
      {
        kind: "wardrobe",
        subject: "Ada",
        statement: "a red coat",
        fromScene: "S01",
        untilScene: null,
      },
    ],
  });
});

test("a bad fact line is skipped and a script without S01 is not saved", () => {
  const script = "## S01 | INT · Room | Dusk\nAda lifts the coat.";
  const output = `${script}\n---FACTS---\nwardrobe | Ada | a red coat | S01 |\nnote | Ada | not five fields`;
  const parsed = parseProfessionalScript(output);
  expect(parsed).toEqual({
    ok: true,
    script,
    facts: [
      {
        kind: "wardrobe",
        subject: "Ada",
        statement: "a red coat",
        fromScene: "S01",
        untilScene: null,
      },
    ],
  });
  expect(parseProfessionalScript("Ada waits.\n---FACTS---\nwardrobe | Ada | a red coat | S01 |")).toEqual({
    ok: false,
    code: "script_unreadable",
  });
});

test("grokText passes a script timeout and does not use the network", async () => {
  const seen: number[] = [];
  const spy = vi.spyOn(AbortSignal, "timeout").mockImplementation((milliseconds: number) => {
    seen.push(milliseconds);
    return new AbortController().signal;
  });
  try {
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ output: [{ content: "ok" }] }), { status: 200 });
    const result = await grokText("secret", "Write.", fetchImpl, scriptGrokTimeoutMs);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.output).toBe("ok");
    expect(seen).toEqual([scriptGrokTimeoutMs]);
  } finally {
    spy.mockRestore();
  }
});
