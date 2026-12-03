export const paystackStatuses = ["not configured", "test", "live"] as const;

export type PaystackStatus = (typeof paystackStatuses)[number];

export function paystackStatus(input: {
  secretKey?: string | null;
  mode?: string | null;
}): PaystackStatus {
  const secret = input.secretKey?.trim() ?? "";
  if (secret === "") return "not configured";
  return input.mode?.trim().toLowerCase() === "live" ? "live" : "test";
}

export function paystackStatusLabel(status: PaystackStatus): string {
  if (status === "not configured") return "Paystack is not configured.";
  if (status === "live") return "Paystack is live.";
  return "Paystack is in test mode.";
}
