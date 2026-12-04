export const planGrantIntervals = ["monthly", "annual"] as const;
export type PlanGrantInterval = (typeof planGrantIntervals)[number];

export const planGrantTerms = ["months", "years", "unlimited"] as const;
export type PlanGrantTerm = (typeof planGrantTerms)[number];

export type PlanGrant = {
  id: string;
  planInterval: PlanGrantInterval;
  term: PlanGrantTerm;
  quantity: number | null;
  endsAt: string | null;
  withdrawnAt: string | null;
  reason: string;
  createdAt: string;
  open: boolean;
};

export type OpenPlanGrant = {
  id: string;
  planInterval: PlanGrantInterval;
  term: PlanGrantTerm;
  quantity: number | null;
  endsAt: string | null;
  reason: string;
};

export function grantLengthLabel(term: PlanGrantTerm, quantity: number | null): string {
  if (term === "unlimited") return "Unlimited";
  if (quantity == null || quantity < 1) return term === "years" ? "Years" : "Months";
  if (term === "years") return quantity === 1 ? "1 year" : `${quantity} years`;
  return quantity === 1 ? "1 month" : `${quantity} months`;
}

export function grantPlanLabel(interval: PlanGrantInterval): "Monthly" | "Annual" {
  return interval === "annual" ? "Annual" : "Monthly";
}
