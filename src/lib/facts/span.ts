import type { Fact, FactKind } from "../domain/fact";

export const sceneNumberPattern = /^S\d+[A-Z]?$/;

export const coveringFactInstruction =
  "Use the fact that covers this scene. Do not use a state from a later scene.";

export function sceneNumberRank(scene: string): number | null {
  const match = /^S(\d+)([A-Z])?$/.exec(scene);
  if (!match?.[1]) return null;
  const suffix = match[2];
  const base = Number(match[1]) * 100;
  if (!suffix) return base;
  return base + suffix.charCodeAt(0) - 64;
}

export function compareSceneNumbers(left: string, right: string): number {
  const leftRank = sceneNumberRank(left);
  const rightRank = sceneNumberRank(right);
  if (leftRank === null || rightRank === null) return 0;
  return leftRank - rightRank;
}

export function firstSceneNumber(script: string | null | undefined): string {
  const match = /^## (S\d+[A-Z]?) \|/m.exec(script ?? "");
  return match?.[1] ?? "S01";
}

export function spanCoversScene(
  fact: Pick<Fact, "fromScene" | "untilScene" | "stillTrue">,
  sceneNumber?: string | null,
): boolean {
  const scene = sceneNumber?.trim() ?? "";
  if (scene === "") return fact.stillTrue && fact.untilScene == null;
  const sceneRank = sceneNumberRank(scene);
  const fromRank = sceneNumberRank(fact.fromScene);
  if (sceneRank === null || fromRank === null || fromRank > sceneRank) return false;
  if (fact.untilScene == null) return true;
  const untilRank = sceneNumberRank(fact.untilScene);
  if (untilRank === null) return false;
  return sceneRank < untilRank;
}

export function carriedFacts<T extends Fact>(
  facts: readonly T[],
  script: string | null | undefined,
): T[] {
  const fromScene = firstSceneNumber(script);
  return facts
    .filter((fact) => fact.untilScene == null)
    .map((fact) => ({
      ...fact,
      fromScene,
      untilScene: null,
      stillTrue: true,
    }));
}

export function closeOpenSpans<T extends Fact>(
  facts: readonly T[],
  next: { kind: FactKind; subject: string; fromScene: string },
): T[] {
  const subject = next.subject.trim();
  const nextRank = sceneNumberRank(next.fromScene);
  if (subject === "" || nextRank === null) return [...facts];
  return facts.map((fact) => {
    if (fact.untilScene != null) return fact;
    if (fact.kind !== next.kind || fact.subject.trim() !== subject) return fact;
    const fromRank = sceneNumberRank(fact.fromScene);
    if (fromRank === null || fromRank > nextRank) return fact;
    return { ...fact, untilScene: next.fromScene, stillTrue: false };
  });
}

export function factLine(fact: Pick<Fact, "kind" | "subject" | "statement">): string {
  return `Fact: ${fact.kind}: ${fact.subject}: ${fact.statement}`;
}

export function spanLabel(fromScene: string, untilScene: string | null): string {
  const from = fromScene.trim() === "" ? "S01" : fromScene.trim();
  if (untilScene == null || untilScene.trim() === "") return `Span ${from}`;
  return `Span ${from} until ${untilScene.trim()}`;
}
