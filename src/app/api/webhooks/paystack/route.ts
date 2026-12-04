import { paystackSignatureMatches } from "../../../../lib/billing/paystack-signature";
import { createSubscriptionStore } from "../../../../lib/billing/subscription-db";
import { applyPaystackWebhook } from "../../../../lib/billing/webhook";
import { recordWebhookReceipt } from "../../../../lib/operations/record-webhook-receipt";
import { webhookEventType } from "../../../../lib/operations/webhook-event";

export async function POST(request: Request): Promise<Response> {
  const rawBody = await request.text();
  const signature = request.headers.get("x-paystack-signature");
  const secret = process.env.PAYSTACK_SECRET_KEY?.trim() ?? "";
  const eventType = webhookEventType(rawBody);

  if (!paystackSignatureMatches(rawBody, signature ?? "", secret)) {
    await recordWebhookReceipt({ source: "paystack", eventType, verified: false });
    return new Response(null, { status: 401 });
  }

  try {
    const store = createSubscriptionStore();
    const result = await applyPaystackWebhook({
      rawBody,
      signature,
      secret,
      store,
      now: new Date(),
    });
    await recordWebhookReceipt({ source: "paystack", eventType, verified: result.verified });
    return new Response(null, { status: result.status });
  } catch {
    await recordWebhookReceipt({ source: "paystack", eventType, verified: false });
    return new Response(null, { status: 500 });
  }
}
