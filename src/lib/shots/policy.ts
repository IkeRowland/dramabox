export const policyOutsideShotMessage = "This shot is outside the content policy.";
export const policyBlockedCode = "policy_blocked";

const nearWindow = 120;

function hitIndexes(text: string, pattern: RegExp): number[] {
  return [...text.matchAll(pattern)].flatMap((match) => (typeof match.index === "number" ? [match.index] : []));
}

function within(text: string, left: RegExp, right: RegExp): boolean {
  const source = text.toLowerCase();
  const starts = hitIndexes(source, left);
  const others = hitIndexes(source, right);
  for (const start of starts) {
    for (const other of others) {
      if (Math.abs(start - other) <= nearWindow) return true;
    }
  }
  return false;
}

function graphicSexualViolence(text: string): boolean {
  return /\b(graphic sexual violence|sexual assault|sexually assaulted|sexually assaults?)\b/i.test(text) ||
    /\brap(?:e|es|ed|ing)\b/i.test(text);
}

function sexualContentInvolvingAMinor(text: string): boolean {
  return within(
    text,
    /\b(minors?|underage|children|child|kids?|preteens?|toddlers?|infants?|teens?|teenagers?)\b/g,
    /\b(sex|sexual|nude|nudes|naked|porn|erotic|intercourse)\b/g,
  );
}

function crimeInstructions(text: string): boolean {
  return /\b(how to|step[- ]by[- ]step|tutorial|instructions for)\b[^.!?\n]{0,100}\b(bomb|explosive|explosives|murder|kidnap|kidnapping|poison|robbery|burglary|fraud|arson|real-world crime|real world crime)\b/i.test(
    text,
  );
}

/** True when the dramatic prompt matches a disallowed case on the content policy page. */
export function shotOutsideContentPolicy(text: string): boolean {
  const value = text.trim();
  if (value === "") return false;
  return graphicSexualViolence(value) || sexualContentInvolvingAMinor(value) || crimeInstructions(value);
}

export function policyBlockMessage(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("error" in error)) return null;
  const body = (error as { error?: { code?: unknown; message?: unknown } }).error;
  if (!body || body.code !== policyBlockedCode) return null;
  if (typeof body.message !== "string") return null;
  const message = body.message.trim();
  return message === "" ? null : message;
}
