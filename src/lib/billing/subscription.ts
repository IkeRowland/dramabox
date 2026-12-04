export const subscriptionIntervals = ["monthly", "annual"] as const;
export type SubscriptionInterval = (typeof subscriptionIntervals)[number];

export const subscriptionStatuses = ["incomplete", "active", "past_due", "cancelled"] as const;
export type SubscriptionStatus = (typeof subscriptionStatuses)[number];

export type OwnSubscription = {
  interval: SubscriptionInterval;
  status: SubscriptionStatus;
  currentPeriodEnd: string | null;
};

export type SubscriptionRecord = {
  organizationId: string;
  interval: SubscriptionInterval;
  status: SubscriptionStatus;
  currentPeriodEnd: string | null;
  paystackCustomerCode: string | null;
  paystackSubscriptionCode: string | null;
};

export type ChargeClaim = {
  eventId: string;
  organizationId: string;
  amountMinor: number;
  currency: string;
  appliedAt: string;
};

export type SubscriptionStore = {
  getByOrganization(organizationId: string): Promise<SubscriptionRecord | null>;
  getByCustomerCode(code: string): Promise<SubscriptionRecord | null>;
  getBySubscriptionCode(code: string): Promise<SubscriptionRecord | null>;
  commitCharge(event: ChargeClaim, record: SubscriptionRecord): Promise<"applied" | "duplicate">;
  markPastDue(organizationId: string): Promise<void>;
  rememberSubscriptionCode(input: {
    organizationId: string;
    customerCode: string | null;
    subscriptionCode: string;
  }): Promise<void>;
  cancel(organizationId: string): Promise<SubscriptionRecord | null>;
};

export function isSubscriptionInterval(value: unknown): value is SubscriptionInterval {
  return value === "monthly" || value === "annual";
}

export function isSubscriptionStatus(value: unknown): value is SubscriptionStatus {
  return value === "incomplete" || value === "active" || value === "past_due" || value === "cancelled";
}
