import { z } from "zod";
import { annualAmountMinor } from "./period";
import type { SubscriptionInterval, SubscriptionRecord, SubscriptionStatus } from "./subscription";

export type PaystackGateway = {
  startSubscription(input: {
    email: string;
    amountMinor: number;
    currency: string;
    interval: SubscriptionInterval;
    organizationId: string;
    callbackUrl: string;
  }): Promise<{ authorizationUrl: string }>;
  disableSubscription(code: string): Promise<void>;
};

export function allowedPaystackCheckoutUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    if (host !== "paystack.com" && !host.endsWith(".paystack.com")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export async function startCheckout(input: {
  role: "owner" | "member";
  organizationId: string;
  email: string;
  interval: unknown;
  monthlyAmountMinor: number | null;
  currency: string | null;
  subscriptionStatus: SubscriptionStatus | null;
  origin: string;
  gateway: PaystackGateway;
}): Promise<{ ok: true; url: string } | { ok: false; code: string }> {
  if (input.role !== "owner") return { ok: false, code: "not_owner" };
  if (input.interval !== "monthly" && input.interval !== "annual") {
    return { ok: false, code: "invalid_interval" };
  }
  if (
    input.monthlyAmountMinor === null ||
    input.currency === null ||
    !Number.isInteger(input.monthlyAmountMinor) ||
    input.monthlyAmountMinor <= 0 ||
    !/^[A-Z]{3}$/.test(input.currency)
  ) {
    return { ok: false, code: "price_unset" };
  }
  if (input.subscriptionStatus === "active") return { ok: false, code: "already_active" };

  const email = z.email().safeParse(input.email);
  if (!email.success) return { ok: false, code: "no_email" };

  let callbackUrl: string;
  try {
    callbackUrl = new URL("/settings", input.origin).toString();
  } catch {
    return { ok: false, code: "paystack" };
  }

  const amountMinor =
    input.interval === "annual" ? annualAmountMinor(input.monthlyAmountMinor) : input.monthlyAmountMinor;

  try {
    const started = await input.gateway.startSubscription({
      email: email.data,
      amountMinor,
      currency: input.currency,
      interval: input.interval,
      organizationId: input.organizationId,
      callbackUrl,
    });
    const url = allowedPaystackCheckoutUrl(started.authorizationUrl);
    if (!url) return { ok: false, code: "paystack" };
    return { ok: true, url };
  } catch {
    return { ok: false, code: "paystack" };
  }
}

export async function cancelPlan(input: {
  role: "owner" | "member";
  record: SubscriptionRecord | null;
  gateway: PaystackGateway;
  cancel: (organizationId: string) => Promise<SubscriptionRecord | null>;
}): Promise<{ ok: true; record: SubscriptionRecord } | { ok: false; code: string }> {
  if (input.role !== "owner") return { ok: false, code: "not_owner" };
  if (!input.record) return { ok: false, code: "no_subscription" };
  if (input.record.status === "cancelled") return { ok: true, record: input.record };

  if (input.record.paystackSubscriptionCode) {
    try {
      await input.gateway.disableSubscription(input.record.paystackSubscriptionCode);
    } catch {
      return { ok: false, code: "cancel_failed" };
    }
  }

  const saved = await input.cancel(input.record.organizationId);
  if (!saved) return { ok: false, code: "cancel_failed" };
  return { ok: true, record: saved };
}
