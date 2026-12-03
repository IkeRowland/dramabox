import { createAdminClient } from "../supabase/admin";
import { safeWebhookEventType } from "./webhook-event";

export async function recordWebhookReceipt(input: {
  source: "muapi" | "paystack";
  eventType: string;
  verified: boolean;
}): Promise<void> {
  const eventType = safeWebhookEventType(input.eventType);
  try {
    const admin = createAdminClient();
    await admin.from("webhook_receipts").insert({
      source: input.source,
      event_type: eventType,
      verified: input.verified,
    });
  } catch {
    return;
  }
}
