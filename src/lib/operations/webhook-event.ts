const safeEvent = /^[A-Za-z0-9._:-]{1,80}$/;

export function webhookEventType(body: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return "unknown";
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "unknown";
  const record = parsed as Record<string, unknown>;
  const candidate = record.event ?? record.event_type ?? record.type;
  if (typeof candidate === "string" && safeEvent.test(candidate)) return candidate;
  return "unknown";
}

export function safeWebhookEventType(value: string): string {
  return safeEvent.test(value) ? value : "unknown";
}
