export function formatGrokUsd(amount: number): string {
  const sign = amount < 0 ? "-" : "";
  return `${sign}$${Math.abs(amount).toFixed(2)}`;
}

export function grokApiBalanceLabel(amount: number): string {
  return `Grok API Balance: ${formatGrokUsd(amount)}`;
}

export function studioGrokBalanceLabel(amount: number): string {
  return `Grok Bal: ${formatGrokUsd(amount)}`;
}

export const grokBalancePollMs = 15_000;
