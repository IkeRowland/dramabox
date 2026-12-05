import type { Fact } from "../domain/fact";
import { openFactsMessage } from "./blanks";
import { sceneMatchKey } from "./extract-bind";
import { sortFacts } from "../facts/rewrite-prompt";
import { sceneHeadings } from "../script/revisions";
import {
  compareSceneNumbers,
  sceneNumberPattern,
  spanCoversScene,
  spanLabel,
} from "../facts/span";

const sceneDot = " \u00B7 ";
const sidePrefix = /^(?:INT|EXT|I\/E)\s*\u00B7\s*/i;
const openBlankOrder = ["age impression", "hair", "build", "materials"];

export type SheetWardrobe = {
  firstScene: string;
  wardrobe: Fact[];
  laterChanges: Fact[];
};

export type SceneStillApproval = {
  id: string;
  sceneNumber: string;
  approved: boolean;
  prompt: string;
  promptStale: boolean;
};

export function stillPromptFacts(facts: readonly Fact[], sceneNumber: string): Fact[] {
  const scene = sceneNumber.trim();
  if (!sceneNumberPattern.test(scene)) return [];
  return sortFacts(
    facts.filter(
      (fact) =>
        (fact.kind === "wardrobe" || fact.kind === "prop") && spanCoversScene(fact, scene),
    ),
  );
}

export function firstWardrobeScene(facts: readonly Fact[], characterName: string): string {
  const name = characterName.trim();
  const scenes = facts
    .filter((fact) => fact.kind === "wardrobe" && fact.subject.trim() === name)
    .map((fact) => fact.fromScene.trim())
    .filter((scene) => sceneNumberPattern.test(scene));
  if (scenes.length === 0) return "S01";
  return scenes.slice().sort(compareSceneNumbers)[0] ?? "S01";
}

export function sheetWardrobe(
  facts: readonly Fact[],
  characterName: string,
  firstScene: string,
): SheetWardrobe {
  const scene = sceneNumberPattern.test(firstScene.trim()) ? firstScene.trim() : "S01";
  const name = characterName.trim();
  const rows = facts.filter((fact) => fact.kind === "wardrobe" && fact.subject.trim() === name);
  return {
    firstScene: scene,
    wardrobe: sortFacts(rows.filter((fact) => spanCoversScene(fact, scene))),
    laterChanges: sortFacts(rows.filter((fact) => !spanCoversScene(fact, scene))),
  };
}

export function laterChangeLine(fact: Pick<Fact, "fromScene" | "untilScene" | "statement">): string {
  return `${spanLabel(fact.fromScene, fact.untilScene)} ${fact.statement}`;
}

export function imageJobGate(blanks: readonly { field: string; status: string }[]): {
  message: string | null;
  jobs: readonly [];
} {
  const open = blanks
    .filter((blank) => blank.status === "open")
    .map((blank) => blank.field.trim())
    .filter((field) => field !== "");
  if (open.length === 0) return { message: null, jobs: [] };
  const ordered = open.slice().sort((left, right) => blankRank(left) - blankRank(right));
  return { message: openFactsMessage(ordered), jobs: [] };
}

export function sceneStillsAfterSpan<T extends SceneStillApproval>(
  scenes: readonly T[],
  span: Pick<Fact, "fromScene" | "untilScene" | "stillTrue">,
): T[] {
  return scenes.map((scene) => {
    const number = scene.sceneNumber.trim();
    if (!sceneNumberPattern.test(number) || !spanCoversScene(span, number)) return scene;
    return { ...scene, approved: false, promptStale: true };
  });
}

export function coveredSceneIds(
  scenes: readonly { id: string; sceneNumbers: readonly string[] }[],
  span: Pick<Fact, "fromScene" | "untilScene" | "stillTrue">,
): string[] {
  return scenes
    .filter((scene) =>
      scene.sceneNumbers.some((sceneNumber) => {
        const number = sceneNumber.trim();
        return sceneNumberPattern.test(number) && spanCoversScene(span, number);
      }),
    )
    .map((scene) => scene.id);
}

export function placeFromHeadingSlug(slug: string): { location: string; time: string } | null {
  const trimmed = slug.trim();
  if (trimmed === "" || trimmed.toUpperCase() === "OMITTED") return null;
  const splitAt = trimmed.lastIndexOf("|");
  if (splitAt === -1) return null;
  const time = trimmed.slice(splitAt + 1).trim();
  const location = trimmed.slice(0, splitAt).trim().replace(sidePrefix, "").trim();
  if (location === "" || time === "") return null;
  return { location, time };
}

export function sceneNumbersForAsset(
  script: string,
  asset: { name: string; location?: string; time?: string },
): string[] {
  const named = namedPlace(asset.name);
  const location = (asset.location ?? "").trim() || named.location;
  const time = (asset.time ?? "").trim() || named.time;
  if (location === "" || time === "") return [];
  const key = sceneMatchKey(location, time);
  const numbers: string[] = [];
  for (const heading of sceneHeadings(script)) {
    const place = placeFromHeadingSlug(heading.slug);
    if (!place) continue;
    if (sceneMatchKey(place.location, place.time) !== key) continue;
    numbers.push(heading.sceneNumber);
  }
  return numbers;
}

export function preferredSceneNumber(numbers: readonly string[]): string | null {
  const valid = numbers.map((number) => number.trim()).filter((number) => sceneNumberPattern.test(number));
  if (valid.length === 0) return null;
  return valid.slice().sort(compareSceneNumbers)[0] ?? null;
}

function blankRank(field: string): number {
  const rank = openBlankOrder.indexOf(field);
  return rank === -1 ? openBlankOrder.length : rank;
}

function namedPlace(name: string): { location: string; time: string } {
  const splitAt = name.indexOf(sceneDot);
  if (splitAt === -1) return { location: name.trim(), time: "" };
  return {
    location: name.slice(0, splitAt).trim(),
    time: name.slice(splitAt + sceneDot.length).trim(),
  };
}
