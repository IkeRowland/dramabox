import type { ModelModality } from "../models/rules";

/** One credit is one US cent. A $10 purchase is 1,000 credits. */
export const usdPerCredit = 0.01;

export type StartingQuote = {
  usd: number;
  unit: string;
};

export function customerCredits(costUsd: number, markupPercent: number): number | null {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return null;
  if (!Number.isFinite(markupPercent) || markupPercent < 0 || markupPercent > 1000) return null;
  const chargedUsd = costUsd * (1 + markupPercent / 100);
  const credits = Math.round((chargedUsd / usdPerCredit) * 10000) / 10000;
  if (!Number.isFinite(credits) || credits <= 0) return null;
  return credits;
}

function chatRates(modelId: string): { input: number; output: number } {
  if (/4\.3|4\.20|4-20/.test(modelId)) return { input: 1.25, output: 2.5 };
  return { input: 2, output: 6 };
}

/** Published xAI starting price for the picked model. Text uses 1,000 input and 1,000 output tokens. */
export function grokStartingQuote(modelId: string, modality: ModelModality): StartingQuote | null {
  const id = modelId.toLowerCase();
  if (modality === "lipsync" || id.includes("lip")) return null;
  if (modality === "chat") {
    const rates = chatRates(id);
    return {
      usd: (1000 * rates.input + 1000 * rates.output) / 1_000_000,
      unit: "1,000 input tokens and 1,000 output tokens",
    };
  }
  if (modality === "image") {
    if (/image-2|imagine-image-2/.test(id)) return { usd: 0.04, unit: "one 1K low image" };
    return { usd: 0.02, unit: "one 1K image" };
  }
  if (modality === "video") {
    if (/lite/.test(id)) return { usd: 0.02, unit: "1 second at 480p" };
    if (/1\.5|1-5/.test(id)) return { usd: 0.08, unit: "1 second at 480p" };
    return { usd: 0.05, unit: "1 second at 480p" };
  }
  if (modality === "voice") return { usd: 0.015, unit: "1,000 characters of speech" };
  return null;
}
