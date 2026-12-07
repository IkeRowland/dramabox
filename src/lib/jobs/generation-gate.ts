import type { SubscriptionStatus } from "../billing/subscription";

export const planRequiredMessage = "A plan is required.";
export const grokKeyRequiredMessage = "A Grok key is required.";
export const grokBillConfirmCopy = "xAI bills your Grok account.";
export const grokTextModelLabel = "Grok 4.7";
export const grokImageModelLabel = "Grok Imagine Image 2.0";
export const grokVideoModelLabel = "Grok Imagine Video 1.5";
export const rewriteConfirmCopy = `Rewrite with ${grokTextModelLabel}. ${grokBillConfirmCopy}`;
export const developConfirmCopy = `Develop with ${grokTextModelLabel} and ${grokImageModelLabel}. ${grokBillConfirmCopy}`;

export const planSettingsHref = "/settings#plan";
export const grokKeySettingsHref = "/settings#grok-key";

export const studioPlanLabels = ["Monthly", "Annual", "No plan"] as const;
export type StudioPlanLabel = (typeof studioPlanLabels)[number];

export const studioGrokKeyLabels = ["Grok key saved", "Add a Grok key"] as const;
export type StudioGrokKeyLabel = (typeof studioGrokKeyLabels)[number];

export function studioPlanLabel(interval: "monthly" | "annual" | null): StudioPlanLabel {
  if (interval === "monthly") return "Monthly";
  if (interval === "annual") return "Annual";
  return "No plan";
}

export function studioGrokKeyLabel(saved: boolean): StudioGrokKeyLabel {
  return saved ? "Grok key saved" : "Add a Grok key";
}

export function periodStillOpen(currentPeriodEnd: string | null, now: Date): boolean {
  if (!currentPeriodEnd) return false;
  const end = Date.parse(currentPeriodEnd);
  if (Number.isNaN(end)) return false;
  return end > now.getTime();
}

export function planAllowsGeneration(input: {
  status: SubscriptionStatus | null;
  currentPeriodEnd: string | null;
  now: Date;
  grantOpen?: boolean;
}): boolean {
  if (input.grantOpen) return true;
  if (input.status !== "active" && input.status !== "cancelled") return false;
  return periodStillOpen(input.currentPeriodEnd, input.now);
}

export function generationRefusal(input: {
  status: SubscriptionStatus | null;
  currentPeriodEnd: string | null;
  keySaved: boolean;
  now: Date;
  grantOpen?: boolean;
}): string | null {
  const planOk = planAllowsGeneration(input);
  const keyOk = input.keySaved;
  if (planOk && keyOk) return null;
  const sentences: string[] = [];
  if (!planOk) sentences.push(planRequiredMessage);
  if (!keyOk) sentences.push(grokKeyRequiredMessage);
  return sentences.join(" ");
}
