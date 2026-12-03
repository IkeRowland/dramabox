import { webhookTokenAccepted } from "../../../../../lib/jobs/webhook-token";
import { recordWebhookReceipt } from "../../../../../lib/operations/record-webhook-receipt";
import { webhookEventType } from "../../../../../lib/operations/webhook-event";

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await context.params;
  const configured = process.env.MUAPI_WEBHOOK_TOKEN ?? "";
  if (!webhookTokenAccepted(token, configured)) {
    await recordWebhookReceipt({ source: "muapi", eventType: "rejected", verified: false });
    return new Response(null, { status: 404 });
  }

  const raw = await request.text();
  await recordWebhookReceipt({
    source: "muapi",
    eventType: webhookEventType(raw),
    verified: true,
  });
  return new Response(null, { status: 200 });
}
