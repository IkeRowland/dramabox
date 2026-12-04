// Server only. The Paystack secret is read here and is never returned to the browser.
import type { PaystackGateway } from "./checkout";
import type { SubscriptionInterval } from "./subscription";

type PaystackPayload = {
  status?: boolean;
  data?: unknown;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

async function paystackRequest(secret: string, method: "GET" | "POST", path: string, body?: unknown): Promise<PaystackPayload> {
  const response = await fetch(`https://api.paystack.co${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as PaystackPayload | null;
  if (!response.ok || !payload || payload.status !== true) {
    throw new Error("paystack_refused");
  }
  return payload;
}

function paystackInterval(interval: SubscriptionInterval): "monthly" | "annually" {
  return interval === "annual" ? "annually" : "monthly";
}

function planName(input: { interval: SubscriptionInterval; currency: string; amountMinor: number }): string {
  return `dramabox-${input.interval}-${input.currency}-${input.amountMinor}`;
}

async function planCode(secret: string, input: {
  interval: SubscriptionInterval;
  currency: string;
  amountMinor: number;
}): Promise<string> {
  const name = planName(input);
  const interval = paystackInterval(input.interval);
  try {
    const created = await paystackRequest(secret, "POST", "/plan", {
      name,
      interval,
      amount: input.amountMinor,
      currency: input.currency,
    });
    const code = readText(asRecord(created.data)?.plan_code);
    if (code) return code;
  } catch {
    // A plan with this name may already exist. The list below finds it.
  }

  const listed = await paystackRequest(secret, "GET", "/plan?perPage=50");
  const rows = Array.isArray(listed.data) ? listed.data : [];
  for (const row of rows) {
    const plan = asRecord(row);
    if (!plan) continue;
    if (readText(plan.name) !== name) continue;
    const code = readText(plan.plan_code);
    if (code) return code;
  }
  throw new Error("paystack_refused");
}

export function createPaystackGateway(secret: string): PaystackGateway {
  return {
    async startSubscription(input) {
      const code = await planCode(secret, input);
      const started = await paystackRequest(secret, "POST", "/transaction/initialize", {
        email: input.email,
        amount: input.amountMinor,
        currency: input.currency,
        plan: code,
        callback_url: input.callbackUrl,
        metadata: {
          organization_id: input.organizationId,
          interval: input.interval,
        },
      });
      const authorizationUrl = readText(asRecord(started.data)?.authorization_url);
      if (!authorizationUrl) throw new Error("paystack_refused");
      return { authorizationUrl };
    },
    async disableSubscription(code) {
      const loaded = await paystackRequest(secret, "GET", `/subscription/${encodeURIComponent(code)}`);
      const token = readText(asRecord(loaded.data)?.email_token);
      if (!token) throw new Error("paystack_refused");
      await paystackRequest(secret, "POST", "/subscription/disable", { code, token });
    },
  };
}

export function paystackGatewayFromEnv(): PaystackGateway | null {
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim() ?? "";
  if (secret === "") return null;
  return createPaystackGateway(secret);
}
