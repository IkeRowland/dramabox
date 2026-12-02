const reversalPrefix = "Reversal: ";

function trimSpaces(value: string): string {
  let start = 0;
  let end = value.length;
  while (start < end && value.charCodeAt(start) === 32) start += 1;
  while (end > start && value.charCodeAt(end - 1) === 32) end -= 1;
  return value.slice(start, end);
}

function scriptLines(script: string): string[] {
  return script.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n");
}

export function reversalMechanisms(script: string): string[] {
  const mechanisms: string[] = [];
  for (const line of scriptLines(script)) {
    const trimmed = trimSpaces(line);
    if (!trimmed.startsWith(reversalPrefix)) continue;
    const mechanism = trimSpaces(trimmed.slice(reversalPrefix.length));
    if (mechanism.length === 0) continue;
    mechanisms.push(mechanism);
  }
  return mechanisms;
}

export function repeatedReversal(script: string, previousScript: string | null): string | null {
  if (previousScript === null) return null;
  const previous = new Set(reversalMechanisms(previousScript));
  for (const mechanism of reversalMechanisms(script)) {
    if (previous.has(mechanism)) return mechanism;
  }
  return null;
}
