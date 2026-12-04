export const annualChargeMonths = 10;
export const annualAccessMonths = 12;
export const monthlyAccessMonths = 1;

export type PlanInterval = "monthly" | "annual";

const zeroDecimalCurrencies = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"]);

export function annualAmountMinor(monthlyAmountMinor: number): number {
  return monthlyAmountMinor * annualChargeMonths;
}

export function accessMonths(interval: PlanInterval): number {
  return interval === "annual" ? annualAccessMonths : monthlyAccessMonths;
}

export function periodEnd(interval: PlanInterval, from: Date): Date {
  const end = new Date(from.getTime());
  end.setUTCMonth(end.getUTCMonth() + accessMonths(interval));
  return end;
}

export function formatMinor(amountMinor: number, currency: string): string {
  const digits = zeroDecimalCurrencies.has(currency) ? 0 : 2;
  const major = amountMinor / 10 ** digits;
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    }).format(major);
  } catch {
    return `${amountMinor} ${currency}`;
  }
}

export function formatPeriodEnd(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(date);
}
