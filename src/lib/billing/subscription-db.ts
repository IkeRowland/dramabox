import { createAdminClient } from "../supabase/admin";
import {
  isSubscriptionInterval,
  isSubscriptionStatus,
  type ChargeClaim,
  type SubscriptionRecord,
  type SubscriptionStore,
} from "./subscription";

type SubscriptionRow = {
  organization_id: string;
  interval: string;
  status: string;
  current_period_end: string | null;
  paystack_customer_code: string | null;
  paystack_subscription_code: string | null;
};

function toRecord(row: SubscriptionRow): SubscriptionRecord | null {
  if (!isSubscriptionInterval(row.interval) || !isSubscriptionStatus(row.status)) return null;
  return {
    organizationId: row.organization_id,
    interval: row.interval,
    status: row.status,
    currentPeriodEnd: row.current_period_end,
    paystackCustomerCode: row.paystack_customer_code,
    paystackSubscriptionCode: row.paystack_subscription_code,
  };
}

const subscriptionColumns =
  "organization_id, interval, status, current_period_end, paystack_customer_code, paystack_subscription_code";

export function createSubscriptionStore(): SubscriptionStore {
  const admin = createAdminClient();

  return {
    async getByOrganization(organizationId) {
      const result = await admin
        .from("organization_subscriptions")
        .select(subscriptionColumns)
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (result.error) throw new Error("subscription_read_failed");
      if (!result.data) return null;
      return toRecord(result.data as SubscriptionRow);
    },
    async getByCustomerCode(code) {
      const result = await admin
        .from("organization_subscriptions")
        .select(subscriptionColumns)
        .eq("paystack_customer_code", code)
        .maybeSingle();
      if (result.error) throw new Error("subscription_read_failed");
      if (!result.data) return null;
      return toRecord(result.data as SubscriptionRow);
    },
    async getBySubscriptionCode(code) {
      const result = await admin
        .from("organization_subscriptions")
        .select(subscriptionColumns)
        .eq("paystack_subscription_code", code)
        .maybeSingle();
      if (result.error) throw new Error("subscription_read_failed");
      if (!result.data) return null;
      return toRecord(result.data as SubscriptionRow);
    },
    async commitCharge(event: ChargeClaim, record: SubscriptionRecord) {
      const result = await admin.rpc("commit_subscription_charge", {
        event_id: event.eventId,
        target_organization_id: record.organizationId,
        next_interval: record.interval,
        next_period_end: record.currentPeriodEnd,
        charged_amount_minor: event.amountMinor,
        charged_currency: event.currency,
        charged_at: event.appliedAt,
        customer_code: record.paystackCustomerCode,
        subscription_code: record.paystackSubscriptionCode,
      });
      if (result.error) throw new Error("subscription_commit_failed");
      return result.data === true ? "applied" : "duplicate";
    },
    async markPastDue(organizationId) {
      const result = await admin
        .from("organization_subscriptions")
        .update({ status: "past_due", updated_at: new Date().toISOString() })
        .eq("organization_id", organizationId)
        .eq("status", "active");
      if (result.error) throw new Error("subscription_update_failed");
    },
    async rememberSubscriptionCode(input) {
      const existing = await admin
        .from("organization_subscriptions")
        .select("organization_id")
        .eq("organization_id", input.organizationId)
        .maybeSingle();
      if (existing.error) throw new Error("subscription_read_failed");
      if (existing.data) {
        const result = await admin
          .from("organization_subscriptions")
          .update({
            paystack_subscription_code: input.subscriptionCode,
            ...(input.customerCode ? { paystack_customer_code: input.customerCode } : {}),
            updated_at: new Date().toISOString(),
          })
          .eq("organization_id", input.organizationId);
        if (result.error) throw new Error("subscription_update_failed");
        return;
      }
      const result = await admin.from("organization_subscriptions").insert({
        organization_id: input.organizationId,
        interval: "monthly",
        status: "incomplete",
        current_period_end: null,
        paystack_customer_code: input.customerCode,
        paystack_subscription_code: input.subscriptionCode,
      });
      if (result.error) throw new Error("subscription_update_failed");
    },
    async cancel(organizationId) {
      const result = await admin
        .from("organization_subscriptions")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("organization_id", organizationId)
        .select(subscriptionColumns)
        .maybeSingle();
      if (result.error) throw new Error("subscription_update_failed");
      if (!result.data) return null;
      return toRecord(result.data as SubscriptionRow);
    },
  };
}
