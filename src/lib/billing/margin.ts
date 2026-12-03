export function parseAmount(value: string | null): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function liveChargeNotAboveCost(input: {
  balanceKind: string;
  creditCharge: number;
  amountUsd: number | null;
}): boolean {
  if (input.balanceKind !== "live") return false;
  if (input.amountUsd === null || !Number.isFinite(input.amountUsd)) return false;
  if (!Number.isFinite(input.creditCharge)) return false;
  return !(input.creditCharge > input.amountUsd);
}
