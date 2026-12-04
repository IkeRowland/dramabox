import { periodEnd } from "./period";
import { paystackSignatureMatches } from "./paystack-signature";
import {
  isSubscriptionInterval,
  type SubscriptionInterval,
  type SubscriptionRecord,
  type SubscriptionStore,
} from "./subscription";

type ChargeEvent = {
  kind: "charge.success";
  eventId: string;
  organizationId: string | null;
  customerCode: string | null;
  subscriptionCode: string | null;
  interval: SubscriptionInterval | null;
  amountMinor: number;
  currency: string | null;
};

type FailureEvent = {
  kind: "invoice.payment_failed";
  organizationId: string | null;
  customerCode: string | null;
  subscriptionCode: string | null;
};

type SubscriptionCreated = {
  kind: "subscription.create";
  organizationId: string | null;
  customerCode: string | null;
  subscriptionCode: string | null;
};

type ParsedEvent = ChargeEvent | FailureEvent | SubscriptionCreated | { kind: "ignored" };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function readInterval(value: unknown): SubscriptionInterval | null {
  const text = readText(value);
  if (text === "monthly") return "monthly";
  if (text === "annual" || text === "annually") return "annual";
  return null;
}

function readUuid(value: unknown): string | null {
  const text = readText(value);
  if (!text || !uuidPattern.test(text)) return null;
  return text;
}

function readMinor(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
}

function readCurrency(value: unknown): string | null {
  const text = readText(value)?.toUpperCase() ?? null;
  if (!text || !/^[A-Z]{3}$/.test(text)) return null;
  return text;
}

function eventId(event: string, data: Record<string, unknown>): string | null {
  const id = data.id;
  if (typeof id === "number" && Number.isFinite(id)) return `${event}:${id}`;
  const text = readText(id);
  if (text) return `${event}:${text}`;
  const reference = readText(data.reference);
  if (reference) return `${event}:${reference}`;
  return null;
}

function readMetadata(data: Record<string, unknown>): Record<string, unknown> {
  const metadata = asRecord(data.metadata);
  if (metadata) return metadata;
  const text = readText(data.metadata);
  if (!text) return {};
  try {
    return asRecord(JSON.parse(text)) ?? {};
  } catch {
    return {};
  }
}

function readMetaValue(metadata: Record<string, unknown>, key: string): unknown {
  if (key in metadata) return metadata[key];
  const fields = metadata.custom_fields;
  if (!Array.isArray(fields)) return undefined;
  for (const field of fields) {
    const row = asRecord(field);
    if (!row) continue;
    const name = readText(row.variable_name) ?? readText(row.display_name);
    if (name === key) return row.value;
  }
  return undefined;
}

function customerCode(data: Record<string, unknown>): string | null {
  const customer = asRecord(data.customer);
  return readText(customer?.customer_code) ?? readText(data.customer_code);
}

function subscriptionCode(data: Record<string, unknown>): string | null {
  const nested = asRecord(data.subscription);
  return (
    readText(data.subscription_code) ??
    readText(nested?.subscription_code) ??
    readText(nested?.code)
  );
}

function parsePaystackEvent(payload: unknown): ParsedEvent {
  const body = asRecord(payload);
  const event = readText(body?.event);
  const data = asRecord(body?.data);
  if (!event || !data) return { kind: "ignored" };

  const metadata = readMetadata(data);
  const organizationId = readUuid(readMetaValue(metadata, "organization_id"));
  const interval =
    readInterval(readMetaValue(metadata, "interval")) ??
    readInterval(asRecord(data.plan)?.interval);

  if (event === "charge.success") {
    const id = eventId(event, data);
    const amountMinor = readMinor(data.amount);
    if (!id || amountMinor === null) return { kind: "ignored" };
    return {
      kind: "charge.success",
      eventId: id,
      organizationId,
      customerCode: customerCode(data),
      subscriptionCode: subscriptionCode(data),
      interval: interval && isSubscriptionInterval(interval) ? interval : null,
      amountMinor,
      currency: readCurrency(data.currency),
    };
  }

  if (event === "invoice.payment_failed") {
    return {
      kind: "invoice.payment_failed",
      organizationId,
      customerCode: customerCode(data),
      subscriptionCode: subscriptionCode(data),
    };
  }

  if (event === "subscription.create") {
    const code = subscriptionCode(data);
    if (!code) return { kind: "ignored" };
    return {
      kind: "subscription.create",
      organizationId,
      customerCode: customerCode(data),
      subscriptionCode: code,
    };
  }

  return { kind: "ignored" };
}

async function organizationFor(
  store: SubscriptionStore,
  input: { organizationId: string | null; customerCode: string | null; subscriptionCode: string | null },
): Promise<SubscriptionRecord | null> {
  if (input.organizationId) return store.getByOrganization(input.organizationId);
  if (input.customerCode) {
    const row = await store.getByCustomerCode(input.customerCode);
    if (row) return row;
  }
  if (input.subscriptionCode) return store.getBySubscriptionCode(input.subscriptionCode);
  return null;
}

async function applyCharge(
  event: ChargeEvent,
  store: SubscriptionStore,
  now: Date,
): Promise<void> {
  const existing = await organizationFor(store, event);
  const organizationId = event.organizationId ?? existing?.organizationId ?? null;
  const interval = event.interval ?? (existing && existing.organizationId === organizationId ? existing.interval : null);
  if (!organizationId || !interval || !event.currency) return;
  if (existing && existing.organizationId !== organizationId) return;

  const record: SubscriptionRecord = {
    organizationId,
    interval,
    status: "active",
    currentPeriodEnd: periodEnd(interval, now).toISOString(),
    paystackCustomerCode: event.customerCode ?? existing?.paystackCustomerCode ?? null,
    paystackSubscriptionCode: event.subscriptionCode ?? existing?.paystackSubscriptionCode ?? null,
  };

  await store.commitCharge(
    {
      eventId: event.eventId,
      organizationId,
      amountMinor: event.amountMinor,
      currency: event.currency,
      appliedAt: now.toISOString(),
    },
    record,
  );
}

async function applyFailure(event: FailureEvent, store: SubscriptionStore): Promise<void> {
  const existing = await organizationFor(store, event);
  if (!existing || existing.status !== "active") return;
  await store.markPastDue(existing.organizationId);
}

async function applySubscriptionCode(event: SubscriptionCreated, store: SubscriptionStore): Promise<void> {
  if (!event.subscriptionCode) return;
  const existing = await organizationFor(store, event);
  const organizationId = event.organizationId ?? existing?.organizationId ?? null;
  if (!organizationId) return;
  await store.rememberSubscriptionCode({
    organizationId,
    customerCode: event.customerCode,
    subscriptionCode: event.subscriptionCode,
  });
}

export async function applyPaystackWebhook(input: {
  rawBody: string;
  signature: string | null;
  secret: string;
  store: SubscriptionStore;
  now: Date;
}): Promise<{ status: number; verified: boolean }> {
  if (!paystackSignatureMatches(input.rawBody, input.signature ?? "", input.secret)) {
    return { status: 401, verified: false };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(input.rawBody);
  } catch {
    return { status: 200, verified: true };
  }

  const event = parsePaystackEvent(payload);
  if (event.kind === "charge.success") await applyCharge(event, input.store, input.now);
  if (event.kind === "invoice.payment_failed") await applyFailure(event, input.store);
  if (event.kind === "subscription.create") await applySubscriptionCode(event, input.store);
  return { status: 200, verified: true };
}
