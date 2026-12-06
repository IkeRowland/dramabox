import type { Fact, FactKind } from "../domain/fact";
import { factLine, sceneNumberPattern } from "../facts/span";

const studioInstructions = `You are the head writer of a short-form drama studio. Write a shooting script that a director, a cast, and an art department can stage without guessing.

Read the source to the end before you write. Keep its plot, its people, and its relationships. Dramatize what is there. Do not summarize it.

The script is scenes a viewer can watch.
- Open the episode on a visible hook in the first scene: a person doing something that raises a question. Do not open on a title card or a recap.
- End the episode on a turn the source already contains: a decision, a reveal, or a cost. Do not add a tease that the source does not support.
- A scene is a heading, then action, then dialogue where people speak. Action says who does what, where they stand, what they hold, and what the face and body do. Write no shot size, no lens, no angle, and no camera move.
- A heading is ## S01 | INT · Location | Dusk or the same shape with EXT. Scene numbers start at S01 and rise by one with no gaps. The time of day is a specific period, such as dusk or late night.
- Dialogue is CharacterName: (state) line. A voice from outside the scene is Name (V.O.): line. A voice outside the frame is Name (O.S.): line. A voice on a call is Name (phone): line. A performance word may follow the mark. Thought becomes an action or an expression, not a speech.
- Each speaking character has one way of talking, taken from the source. Do not give two people the same voice.
- When clothes or a held object change, show the change in action in the scene where it happens.
- Add no character, place, reversal, humiliation, or rescue that the source does not contain.
- Write in English. Dialogue is spoken language. Do not put a prose paragraph inside a speech.

After the last scene, write a line that is only ---FACTS---.
Then one fact per line:
kind | subject | statement | from_scene | until_scene
kind is motive, wardrobe, prop, or event.
from_scene is the first scene where the fact is true, such as S01.
until_scene is the scene where it stops, or empty while it is still true.
Omit a fact the script does not show.`;

const storyRuleInstruction =
  "Do not break a story rule. Do not copy these rules into a visual style.";

const maxEpisodes = 40;

/** A source this long, with no episode headings, is one short story and stays one episode. A longer source is a novel and can be split. */
export const singleEpisodeMaxChars = 40_000;

const factKinds = ["motive", "wardrobe", "prop", "event"] as const;

export type ProfessionalScriptContext = {
  worldRules?: string | null;
  packBody?: string | null;
  facts?: readonly Pick<Fact, "kind" | "subject" | "statement" | "stillTrue">[] | null;
};

export type ScriptSlice = {
  title: string;
  text: string;
};

export type EpisodePlanEntry = {
  title: string;
  start: string;
  end: string;
};

export type EpisodePlanResult =
  | { ok: true; episodes: EpisodePlanEntry[] }
  | { ok: false; code: "plan_unreadable" };

export type LocatedSlices =
  | { ok: true; slices: ScriptSlice[] }
  | { ok: false; code: "plan_unreadable" };

export type ScriptFactLine = {
  kind: FactKind;
  subject: string;
  statement: string;
  fromScene: string;
  untilScene: string | null;
};

export type ProfessionalScriptResult =
  | { ok: true; script: string; facts: ScriptFactLine[] }
  | { ok: false; code: "script_unreadable" };

const planUnreadable = { ok: false, code: "plan_unreadable" } as const;
const scriptUnreadable = { ok: false, code: "script_unreadable" } as const;

function storyRulesBlock(worldRules: string | null | undefined): string {
  const rules = typeof worldRules === "string" ? worldRules.trim() : "";
  if (rules === "") return "";
  return `Story rules:\n${rules}\n${storyRuleInstruction}`;
}

export function professionalScriptPrompt(source: string, context?: ProfessionalScriptContext | null): string {
  const blocks = [studioInstructions];
  const rules = storyRulesBlock(context?.worldRules);
  if (rules !== "") blocks.push(rules);
  const pack = typeof context?.packBody === "string" ? context.packBody.trim() : "";
  if (pack !== "") blocks.push(pack);
  const facts = (context?.facts ?? []).filter((fact) => fact.stillTrue);
  if (facts.length > 0) {
    blocks.push(`Still true, do not contradict:\n${facts.map((fact) => factLine(fact)).join("\n")}`);
  }
  return `${blocks.join("\n\n")}\n\nSource:\n${source}`;
}

export function episodeRewritePrompt(
  script: string,
  rawText: string,
  context?: ProfessionalScriptContext | null,
): string {
  const raw = rawText.trim();
  if (raw === "") return professionalScriptPrompt(script, context);
  return `${professionalScriptPrompt(raw, context)}\n\nCurrent script:\n${script}`;
}

const ones = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"] as const;

const headingNumber =
  /^(thirty|twenty(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?|nineteen|eighteen|seventeen|sixteen|fifteen|fourteen|thirteen|twelve|eleven|ten|nine|eight|seven|six|five|four|three|two|one)\b([\s\S]*)$/i;

function wordToNumber(raw: string): number | null {
  const word = raw.toLowerCase().replace(/[\s-]+/g, " ").trim();
  const unit = ones.indexOf(word as (typeof ones)[number]);
  if (unit >= 0) return unit + 1;
  const teens = [
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
  ];
  const teen = teens.indexOf(word);
  if (teen >= 0) return teen + 10;
  if (word === "twenty") return 20;
  if (word === "thirty") return 30;
  if (word.startsWith("twenty ")) {
    const rest = ones.indexOf(word.slice("twenty ".length) as (typeof ones)[number]);
    if (rest >= 0) return 21 + rest;
  }
  return null;
}

function titleAfter(after: string): string {
  return after.replace(/^[\s:.,\u2013\u2014-]+/, "").trim();
}

function headingFromLine(line: string): { number: number; title: string } | null {
  const labeled = /^(?:episode|chapter)\s+([\s\S]+)$/i.exec(line.trim());
  if (!labeled?.[1]) return null;
  const rest = labeled[1];
  const digits = /^(\d+)(?!\d)([\s\S]*)$/.exec(rest);
  if (digits?.[1]) {
    const number = Number(digits[1]);
    if (number < 1 || number > 30) return null;
    return { number, title: titleAfter(digits[2] ?? "") };
  }
  const words = headingNumber.exec(rest);
  if (!words?.[1]) return null;
  const number = wordToNumber(words[1]);
  if (number === null || number < 1 || number > 30) return null;
  return { number, title: titleAfter(words[2] ?? "") };
}

type LineSpan = { start: number; text: string };

function lineSpans(source: string): LineSpan[] {
  const spans: LineSpan[] = [];
  let start = 0;
  for (let index = 0; index < source.length; index += 1) {
    if (source.charCodeAt(index) !== 10) continue;
    spans.push({ start, text: source.slice(start, index).replace(/\r$/, "") });
    start = index + 1;
  }
  if (start < source.length) {
    spans.push({ start, text: source.slice(start).replace(/\r$/, "") });
  }
  return spans;
}

export function splitMarkedSource(source: string): ScriptSlice[] | null {
  const lines = lineSpans(source);
  const headings = lines.flatMap((line) => {
    const heading = headingFromLine(line.text);
    return heading ? [{ line, heading }] : [];
  });
  if (headings.length < 2) return null;
  return headings.map((heading, index) => {
    const next = headings[index + 1];
    const title = heading.heading.title === "" ? `Episode ${heading.heading.number}` : heading.heading.title;
    return {
      title,
      text: source.slice(heading.line.start, next ? next.line.start : source.length),
    };
  });
}

export function sourceFitsOneEpisode(source: string): boolean {
  const length = source.trim().length;
  return length > 0 && length <= singleEpisodeMaxChars;
}

export function episodePlanPrompt(source: string): string {
  return [
    'Return JSON only: {"episodes":[{"title":"...","start":"...","end":"..."}]}.',
    "start and end are exact substrings copied from the source, long enough to occur once.",
    "This source is a novel. Give each episode a stretch of the story, about the length of a short story, not a single scene.",
    "Split at a chapter break, a new day, or a new dramatic question.",
    "Do not start a new episode only because the room changes.",
    "Keep the source's own chapter breaks when they exist.",
    `Return at least two episodes and at most ${maxEpisodes}.`,
    "",
    "Source:",
    source,
  ].join("\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function planEntry(value: unknown): EpisodePlanEntry | null {
  if (!isRecord(value)) return null;
  if (typeof value.title !== "string" || typeof value.start !== "string" || typeof value.end !== "string") {
    return null;
  }
  const title = value.title.trim();
  if (title === "" || value.start.trim() === "" || value.end.trim() === "") return null;
  return { title, start: value.start, end: value.end };
}

export function parseEpisodePlan(json: string): EpisodePlanResult {
  let payload: unknown;
  try {
    payload = JSON.parse(json);
  } catch {
    return planUnreadable;
  }
  if (!isRecord(payload) || !Array.isArray(payload.episodes)) return planUnreadable;
  if (payload.episodes.length < 1 || payload.episodes.length > maxEpisodes) return planUnreadable;
  const episodes: EpisodePlanEntry[] = [];
  for (const item of payload.episodes) {
    const entry = planEntry(item);
    if (!entry) return planUnreadable;
    episodes.push(entry);
  }
  return { ok: true, episodes };
}

export function locateEpisodeSlices(source: string, plan: readonly EpisodePlanEntry[]): LocatedSlices {
  if (plan.length < 1 || plan.length > maxEpisodes) return planUnreadable;
  const slices: ScriptSlice[] = [];
  let previousEnd = -1;
  for (const episode of plan) {
    const entry = planEntry(episode);
    if (!entry) return planUnreadable;
    const startAt = source.indexOf(entry.start);
    if (startAt < 0) return planUnreadable;
    const endAt = source.indexOf(entry.end, startAt);
    if (endAt < 0) return planUnreadable;
    const endExclusive = endAt + entry.end.length;
    if (startAt < previousEnd) return planUnreadable;
    previousEnd = endExclusive;
    slices.push({ title: entry.title, text: source.slice(startAt, endExclusive) });
  }
  return { ok: true, slices };
}

function isFactKind(value: string): value is FactKind {
  return (factKinds as readonly string[]).includes(value);
}

function parseFactLine(line: string): ScriptFactLine | null {
  const fields = line.split("|");
  if (fields.length !== 5) return null;
  const kind = fields[0]?.trim() ?? "";
  const subject = fields[1]?.trim() ?? "";
  const statement = fields[2]?.trim() ?? "";
  const fromScene = fields[3]?.trim() ?? "";
  const untilScene = fields[4]?.trim() ?? "";
  if (!isFactKind(kind)) return null;
  if (!sceneNumberPattern.test(fromScene)) return null;
  if (untilScene !== "" && !sceneNumberPattern.test(untilScene)) return null;
  return {
    kind,
    subject,
    statement,
    fromScene,
    untilScene: untilScene === "" ? null : untilScene,
  };
}

function splitOnFacts(output: string): { script: string; factLines: string[] } {
  const lines = output.split(/\r?\n/);
  const marker = lines.findIndex((line) => line.trim() === "---FACTS---");
  if (marker < 0) return { script: output, factLines: [] };
  let offset = 0;
  for (let index = 0; index < marker; index += 1) {
    offset += lines[index]?.length ?? 0;
    if (output.startsWith("\r\n", offset)) offset += 2;
    else if (output.startsWith("\n", offset)) offset += 1;
    else break;
  }
  return {
    script: output.slice(0, offset).replace(/\r?\n$/, ""),
    factLines: lines.slice(marker + 1),
  };
}

export function parseProfessionalScript(output: string): ProfessionalScriptResult {
  const split = splitOnFacts(output);
  if (!/^## S01 \|/m.test(split.script)) return scriptUnreadable;
  const facts = split.factLines.flatMap((line) => {
    const fact = parseFactLine(line);
    return fact ? [fact] : [];
  });
  return { ok: true, script: split.script, facts };
}
