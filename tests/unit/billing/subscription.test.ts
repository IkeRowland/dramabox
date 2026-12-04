import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { PlanSection } from "../../../src/components/settings/PlanSection";
import { cancelPlan, startCheckout, type PaystackGateway } from "../../../src/lib/billing/checkout";
import { accessMonths, annualAmountMinor, periodEnd } from "../../../src/lib/billing/period";
import { signPaystackBody } from "../../../src/lib/billing/paystack-signature";
import type { ChargeClaim, SubscriptionRecord, SubscriptionStore } from "../../../src/lib/billing/subscription";
import { applyPaystackWebhook } from "../../../src/lib/billing/webhook";

const orgId = "11111111-1111-4111-8111-111111111111";
const secret = "unit-test-secret";

function memoryStore() {
  const rows = new Map<string, SubscriptionRecord>();
  const events = new Map<string, ChargeClaim>();
  const store: SubscriptionStore = {
    async getByOrganization(organizationId) {
      return rows.get(organizationId) ?? null;
    },
    async getByCustomerCode(code) {
      for (const row of rows.values()) {
        if (row.paystackCustomerCode === code) return row;
      }
      return null;
    },
    async getBySubscriptionCode(code) {
      for (const row of rows.values()) {
        if (row.paystackSubscriptionCode === code) return row;
      }
      return null;
    },
    async commitCharge(event, record) {
      if (events.has(event.eventId)) return "duplicate";
      events.set(event.eventId, event);
      rows.set(record.organizationId, record);
      return "applied";
    },
    async markPastDue(organizationId) {
      const row = rows.get(organizationId);
      if (!row || row.status !== "active") return;
      rows.set(organizationId, { ...row, status: "past_due" });
    },
    async rememberSubscriptionCode(input) {
      const row = rows.get(input.organizationId);
      if (!row) return;
      rows.set(input.organizationId, {
        ...row,
        paystackSubscriptionCode: input.subscriptionCode,
        paystackCustomerCode: input.customerCode ?? row.paystackCustomerCode,
      });
    },
    async cancel(organizationId) {
      const row = rows.get(organizationId);
      if (!row) return null;
      const next: SubscriptionRecord = { ...row, status: "cancelled" };
      rows.set(organizationId, next);
      return next;
    },
  };
  return { store, events };
}

function chargeBody(input: { id: number; interval: "monthly" | "annual"; amount: number }): string {
  return JSON.stringify({
    event: "charge.success",
    data: {
      id: input.id,
      amount: input.amount,
      currency: "NGN",
      metadata: { organization_id: orgId, interval: input.interval },
      customer: { customer_code: "CUS_test" },
      subscription_code: "SUB_test",
    },
  });
}

function gateway(seen: number[]): PaystackGateway {
  return {
    async startSubscription(input) {
      seen.push(input.amountMinor);
      return { authorizationUrl: "https://checkout.paystack.com/unit" };
    },
    async disableSubscription() {
      throw new Error("not used");
    },
  };
}

test("annual is monthly times ten and lasts twelve months", () => {
  expect(annualAmountMinor(5000)).toBe(50000);
  expect(accessMonths("monthly")).toBe(1);
  expect(accessMonths("annual")).toBe(12);
  const from = new Date("2026-01-15T00:00:00.000Z");
  expect(periodEnd("monthly", from).toISOString()).toBe("2026-02-15T00:00:00.000Z");
  expect(periodEnd("annual", from).toISOString()).toBe("2027-01-15T00:00:00.000Z");
});

test("a Paystack test charge applies once for monthly and once for annual", async () => {
  const { store, events } = memoryStore();
  const monthly = chargeBody({ id: 41, interval: "monthly", amount: 5000 });
  const monthlySignature = signPaystackBody(monthly, secret);
  const rejected = await applyPaystackWebhook({
    rawBody: monthly,
    signature: "not-the-signature",
    secret,
    store,
    now: new Date("2026-03-01T00:00:00.000Z"),
  });
  expect(rejected.status).toBe(401);
  expect(await store.getByOrganization(orgId)).toBeNull();

  const first = await applyPaystackWebhook({
    rawBody: monthly,
    signature: monthlySignature,
    secret,
    store,
    now: new Date("2026-03-01T00:00:00.000Z"),
  });
  expect(first.status).toBe(200);
  const afterMonthly = await store.getByOrganization(orgId);
  expect(afterMonthly?.status).toBe("active");
  expect(afterMonthly?.interval).toBe("monthly");
  expect(afterMonthly?.currentPeriodEnd).toBe("2026-04-01T00:00:00.000Z");

  const replay = await applyPaystackWebhook({
    rawBody: monthly,
    signature: monthlySignature,
    secret,
    store,
    now: new Date("2026-08-01T00:00:00.000Z"),
  });
  expect(replay.status).toBe(200);
  expect((await store.getByOrganization(orgId))?.currentPeriodEnd).toBe(afterMonthly?.currentPeriodEnd);

  const annual = chargeBody({ id: 42, interval: "annual", amount: 50000 });
  const annualResult = await applyPaystackWebhook({
    rawBody: annual,
    signature: signPaystackBody(annual, secret),
    secret,
    store,
    now: new Date("2026-03-01T00:00:00.000Z"),
  });
  expect(annualResult.status).toBe(200);
  const afterAnnual = await store.getByOrganization(orgId);
  expect(afterAnnual?.interval).toBe("annual");
  expect(afterAnnual?.status).toBe("active");
  expect(afterAnnual?.currentPeriodEnd).toBe("2027-03-01T00:00:00.000Z");
  expect(events.size).toBe(2);

  const failed = JSON.stringify({
    event: "invoice.payment_failed",
    data: {
      id: 90,
      metadata: { organization_id: orgId },
      customer: { customer_code: "CUS_test" },
    },
  });
  const failure = await applyPaystackWebhook({
    rawBody: failed,
    signature: signPaystackBody(failed, secret),
    secret,
    store,
    now: new Date("2027-03-01T00:00:00.000Z"),
  });
  expect(failure.status).toBe(200);
  const pastDue = await store.getByOrganization(orgId);
  expect(pastDue?.status).toBe("past_due");
  expect(pastDue?.currentPeriodEnd).toBe("2027-03-01T00:00:00.000Z");
});

test("only the owner can start checkout, and annual is ten months of the monthly amount", async () => {
  const seen: number[] = [];
  const ownerGateway = gateway(seen);
  const base = {
    organizationId: orgId,
    email: "owner@example.com",
    monthlyAmountMinor: 5000,
    currency: "NGN",
    subscriptionStatus: null,
    origin: "https://dramabox.test",
    gateway: ownerGateway,
  };
  const monthly = await startCheckout({ ...base, role: "owner", interval: "monthly" });
  const annual = await startCheckout({ ...base, role: "owner", interval: "annual" });
  expect(monthly).toEqual({ ok: true, url: "https://checkout.paystack.com/unit" });
  expect(annual).toEqual({ ok: true, url: "https://checkout.paystack.com/unit" });
  expect(seen).toEqual([5000, 50000]);

  let calls = 0;
  const member = await startCheckout({
    ...base,
    role: "member",
    interval: "monthly",
    gateway: {
      async startSubscription() {
        calls += 1;
        return { authorizationUrl: "https://checkout.paystack.com/unit" };
      },
      async disableSubscription() {
        calls += 1;
      },
    },
  });
  expect(member).toEqual({ ok: false, code: "not_owner" });
  expect(calls).toBe(0);
});

test("cancel stops the next charge and leaves the period end", async () => {
  const record: SubscriptionRecord = {
    organizationId: orgId,
    interval: "annual",
    status: "active",
    currentPeriodEnd: "2027-03-01T00:00:00.000Z",
    paystackCustomerCode: "CUS_test",
    paystackSubscriptionCode: "SUB_test",
  };
  let disabled = "";
  const cancelled = await cancelPlan({
    role: "owner",
    record,
    gateway: {
      async startSubscription() {
        throw new Error("not used");
      },
      async disableSubscription(code) {
        disabled = code;
      },
    },
    cancel: async () => ({ ...record, status: "cancelled" }),
  });
  expect(disabled).toBe("SUB_test");
  expect(cancelled).toEqual({
    ok: true,
    record: { ...record, status: "cancelled" },
  });

  let memberCalls = 0;
  const denied = await cancelPlan({
    role: "member",
    record,
    gateway: {
      async startSubscription() {
        memberCalls += 1;
        throw new Error("not used");
      },
      async disableSubscription() {
        memberCalls += 1;
      },
    },
    cancel: async () => {
      memberCalls += 1;
      return record;
    },
  });
  expect(denied).toEqual({ ok: false, code: "not_owner" });
  expect(memberCalls).toBe(0);
});

test("the plan page states two months off and the top bar has no credit balance", () => {
  const owner = renderToStaticMarkup(
    createElement(PlanSection, {
      monthlyAmountMinor: 5000,
      currency: "NGN",
      isOwner: true,
      subscription: null,
      grant: null,
      notice: null,
      loadFailed: false,
    }),
  );
  expect(owner).toContain("2 months off");
  expect(owner).toContain("The annual plan is two months off.");
  expect(owner).toContain("Pay monthly");
  expect(owner).toContain("Pay annual");

  const member = renderToStaticMarkup(
    createElement(PlanSection, {
      monthlyAmountMinor: 5000,
      currency: "NGN",
      isOwner: false,
      subscription: null,
      grant: null,
      notice: null,
      loadFailed: false,
    }),
  );
  expect(member).toContain("Only the owner can start checkout.");
  expect(member).not.toContain("Pay monthly");
  expect(member).not.toContain("Pay annual");

  const bar = readFileSync("src/components/studio/StudioTopBar.tsx", "utf8");
  const shell = readFileSync("src/components/studio/StudioShell.tsx", "utf8");
  const settings = readFileSync("src/app/(studio)/(chrome)/settings/page.tsx", "utf8");
  const billing = readFileSync("src/app/(admin)/admin/billing/page.tsx", "utf8");
  expect(bar).not.toContain("creditLine");
  expect(shell).not.toContain("ledger_entries");
  expect(settings).not.toContain("PAYSTACK_SECRET_KEY");
  expect(settings).not.toContain("api.paystack.co");
  expect(billing).toContain("Credit packs are not listed");
  expect(billing).not.toContain("AddPackForm");
  expect(billing).not.toContain("{process.env.PAYSTACK_SECRET_KEY}");
});

test("the subscription migration stores one monthly price and applies an event once", () => {
  const migration = readFileSync("supabase/migrations/20261204210000_subscription_fee.sql", "utf8");
  expect(migration).toContain("create table public.billing_settings");
  expect(migration).toContain("monthly_amount_minor integer not null");
  expect(migration).not.toContain("annual_amount");
  expect(migration).toContain("create table public.organization_subscriptions");
  expect(migration).toContain("create table public.billing_events");
  expect(migration).toContain("on conflict (paystack_event_id) do nothing");
  const columnGrant = migration.slice(
    migration.indexOf("grant select ("),
    migration.indexOf(") on table public.organization_subscriptions"),
  );
  expect(columnGrant).toContain("organization_id");
  expect(columnGrant).toContain("current_period_end");
  expect(columnGrant).not.toContain("paystack_");
  expect(migration).toContain("if not public.is_platform_admin()");

  const holdStart = migration.indexOf("create or replace function public.ledger_hold");
  const holdEnd = migration.indexOf("create or replace function public.ledger_void");
  const hold = migration.slice(holdStart, holdEnd);
  expect(hold).not.toContain("balance_insufficient");
  expect(hold).not.toContain("insert into public.ledger_entries");

  const styleStart = migration.indexOf("create or replace function public.enqueue_style_develop");
  const styleEnd = migration.indexOf("create or replace function public.read_operations_home");
  const style = migration.slice(styleStart, styleEnd);
  expect(style).not.toContain("balance_insufficient");
  expect(style).not.toContain("insert into public.ledger_entries");
  expect(migration).not.toMatch(/delete from\s+(public\.)?ledger_entries/i);
  expect(migration).not.toMatch(/delete from\s+(public\.)?credit_packs/i);
});
