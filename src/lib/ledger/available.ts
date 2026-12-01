export interface AvailableEntry {
  kind: "grant" | "purchase" | "debit" | "void";
  balanceKind: "sandbox" | "live";
  credits: number;
}

export function available(entries: readonly AvailableEntry[], kind: "sandbox" | "live"): number {
  return entries.reduce((sum, entry) => {
    if (entry.balanceKind !== kind) return sum;
    if (entry.kind === "debit") return sum - entry.credits;
    return sum + entry.credits;
  }, 0);
}
