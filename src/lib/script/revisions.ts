const headingPattern = /^## (S\d+[A-Z]?) \| (.*)$/;

export const sceneNumberUsed = "That scene number is already used.";

export type SceneHeading = {
  sceneNumber: string;
  slug: string;
};

export type ScriptRevisionSnapshot = {
  body: string;
  sceneNumbers: readonly string[];
};

function scriptLines(script: string): string[] {
  return script.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
}

export function sceneHeadings(script: string): SceneHeading[] {
  const headings: SceneHeading[] = [];
  for (const line of scriptLines(script)) {
    const match = headingPattern.exec(line.trim());
    if (!match?.[1] || match[2] === undefined) continue;
    headings.push({ sceneNumber: match[1], slug: match[2].trim() });
  }
  return headings;
}

export function sceneNumbersIn(script: string): string[] {
  return sceneHeadings(script).map((heading) => heading.sceneNumber);
}

export function sceneNumberConflict(
  script: string,
  previous: readonly ScriptRevisionSnapshot[],
): string | null {
  const headings = sceneHeadings(script);
  const seen = new Set<string>();
  for (const heading of headings) {
    if (seen.has(heading.sceneNumber)) return sceneNumberUsed;
    seen.add(heading.sceneNumber);
  }

  const owners = new Map<string, string>();
  const slugs = new Map<string, string>();
  const required = new Set<string>();
  for (const revision of previous) {
    for (const sceneNumber of revision.sceneNumbers) required.add(sceneNumber);
    for (const heading of sceneHeadings(revision.body)) {
      required.add(heading.sceneNumber);
      if (heading.slug === "OMITTED") continue;
      if (!owners.has(heading.sceneNumber)) owners.set(heading.sceneNumber, heading.slug);
      if (!slugs.has(heading.slug)) slugs.set(heading.slug, heading.sceneNumber);
    }
  }

  for (const heading of headings) {
    if (heading.slug === "OMITTED") continue;
    const owned = owners.get(heading.sceneNumber);
    if (owned !== undefined && owned !== heading.slug) return sceneNumberUsed;
    const numbered = slugs.get(heading.slug);
    if (numbered !== undefined && numbered !== heading.sceneNumber) return sceneNumberUsed;
  }

  for (const sceneNumber of required) {
    if (!seen.has(sceneNumber)) return sceneNumberUsed;
  }
  return null;
}

export function retainRevision(
  previous: readonly ScriptRevisionSnapshot[],
  next: ScriptRevisionSnapshot,
): ScriptRevisionSnapshot[] {
  return [...previous, next];
}

export function scriptWithoutOmittedScenes(script: string): string {
  const lines = scriptLines(script);
  let skipping = false;
  let changed = false;
  const kept: string[] = [];
  for (const line of lines) {
    const match = headingPattern.exec(line.trim());
    if (match) {
      skipping = (match[2] ?? "").trim() === "OMITTED";
      if (skipping) {
        changed = true;
        continue;
      }
    }
    if (skipping) {
      changed = true;
      continue;
    }
    kept.push(line);
  }
  if (!changed) return script;
  return kept.join("\n");
}

const lockMonths = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export function formatLockDate(lockedAt: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(lockedAt.trim());
  if (!match) return null;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const monthName = lockMonths[month - 1];
  if (!monthName) return null;
  return `Locked ${String(day)} ${monthName} ${match[1]}`;
}
