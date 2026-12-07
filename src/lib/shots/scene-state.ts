import { sceneMatchKey } from "../assets/extract-bind";
import { firstWardrobeScene, placeFromHeadingSlug, sheetWardrobe } from "../assets/scene-state";
import type { Fact } from "../domain/fact";
import { compareSceneNumbers, coveringFactInstruction, factLine, sceneNumberPattern, spanCoversScene } from "../facts/span";
import { sortFacts } from "../facts/rewrite-prompt";
import { sceneHeadings } from "../script/revisions";

const sceneDot = " \u00B7 ";
const sidePrefix = /^(?:INT|EXT|I\/E)\s*\u00B7\s*/i;

export function boundScenePlace(input: {
  name: string;
  location?: string | null;
  time?: string | null;
}): { location: string; time: string } {
  const named = namedPlace(input.name);
  const location = bareLocation(input.location?.trim() || named.location);
  const time = (input.time?.trim() || named.time).trim();
  return { location, time };
}

export function sceneNumberForShot(input: {
  script: string;
  location: string;
  time: string;
  stored?: string | null;
}): string | null {
  const matches = matchingSceneNumbers(input.script, input.location, input.time);
  const stored = input.stored?.trim() ?? "";
  if (sceneNumberPattern.test(stored) && matches.includes(stored)) return stored;
  if (matches.length === 1) return matches[0] ?? null;
  return null;
}

export function shotFactLines(facts: readonly Fact[], sceneNumber: string): string[] {
  const scene = sceneNumber.trim();
  if (!sceneNumberPattern.test(scene)) return [];
  const covering = sortFacts(
    facts.filter(
      (fact) => (fact.kind === "wardrobe" || fact.kind === "prop") && spanCoversScene(fact, scene),
    ),
  );
  if (covering.length === 0) return [];
  return [...covering.map((fact) => factLine(fact)), coveringFactInstruction];
}

export function appendFactLines(prompt: string, factLines: readonly string[]): string {
  const lines = factLines.map((line) => line.trim()).filter((line) => line !== "");
  if (lines.length === 0) return prompt;
  if (prompt.trim() === "") return lines.join("\n");
  return `${prompt}\n${lines.join("\n")}`;
}

export function referenceSourceStatement(
  facts: readonly Fact[],
  subject: string,
  kind: "wardrobe" | "prop",
): string {
  const name = subject.trim();
  if (name === "") return "";
  if (kind === "wardrobe") {
    const first = firstWardrobeScene(facts, name);
    const row = sheetWardrobe(facts, name, first).wardrobe.find((fact) => fact.statement.trim() !== "");
    return row?.statement.trim() ?? "";
  }
  const rows = facts
    .filter((fact) => fact.kind === "prop" && fact.subject.trim() === name && fact.statement.trim() !== "")
    .slice()
    .sort((left, right) => compareSceneNumbers(left.fromScene, right.fromScene));
  return rows[0]?.statement.trim() ?? "";
}

export function referenceSpanBlock(input: {
  statement: string;
  facts: readonly Fact[];
  sceneNumber: string;
  subject: string;
}): { blocked: boolean; blockReason: string | null } {
  const shown = input.statement.trim();
  const subject = input.subject.trim();
  const scene = input.sceneNumber.trim();
  if (shown === "" || subject === "" || !sceneNumberPattern.test(scene)) {
    return { blocked: false, blockReason: null };
  }
  const covering = sortFacts(
    input.facts.filter(
      (fact) =>
        fact.subject.trim() === subject &&
        (fact.kind === "wardrobe" || fact.kind === "prop") &&
        spanCoversScene(fact, scene),
    ),
  )
    .map((fact) => fact.statement.trim())
    .filter((statement) => statement !== "");
  if (covering.length === 0 || covering.includes(shown)) return { blocked: false, blockReason: null };
  return { blocked: true, blockReason: `This reference shows a different state: ${shown}.` };
}

export function isReferenceStateReason(reason: string | null | undefined): boolean {
  const text = typeof reason === "string" ? reason.trim() : "";
  return text.startsWith("This reference shows a different state:") && text.endsWith(".");
}

function matchingSceneNumbers(script: string, location: string, time: string): string[] {
  const place = bareLocation(location);
  const when = time.trim();
  if (place === "" || when === "") return [];
  const key = sceneMatchKey(place, when);
  const numbers: string[] = [];
  for (const heading of sceneHeadings(script)) {
    const parsed = placeFromHeadingSlug(heading.slug);
    if (!parsed) continue;
    if (sceneMatchKey(parsed.location, parsed.time) !== key) continue;
    if (!sceneNumberPattern.test(heading.sceneNumber)) continue;
    numbers.push(heading.sceneNumber);
  }
  return numbers;
}

function bareLocation(location: string): string {
  return location.trim().replace(sidePrefix, "").trim();
}

function namedPlace(name: string): { location: string; time: string } {
  const splitAt = name.indexOf(sceneDot);
  if (splitAt === -1) return { location: name.trim(), time: "" };
  return {
    location: name.slice(0, splitAt).trim(),
    time: name.slice(splitAt + sceneDot.length).trim(),
  };
}
