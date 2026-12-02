export type ChatDraftQuoteRow = {
  creditPrice: number | null;
  latestAmountUsd: number | null;
};

export type ChatDraftQuote =
  | {
      ok: true;
      creditCharge: number;
      amountUsdEstimate: number | null;
      balanceKind: "sandbox";
    }
  | { ok: false; code: "below_cost" };

export type RewriteStartBlock =
  | "script_locked"
  | "raw_empty"
  | "rewrite_running"
  | "recoverable";

export type RewritePhase = "start" | "running" | "recover" | "finished" | "blocked";

export function quoteChatDraft(row: ChatDraftQuoteRow | null): ChatDraftQuote {
  if (!row) return { ok: false, code: "below_cost" };
  const price = row.creditPrice;
  if (price === null || !Number.isFinite(price) || price <= 0) {
    return { ok: false, code: "below_cost" };
  }
  const estimate = row.latestAmountUsd;
  if (estimate !== null && (!Number.isFinite(estimate) || price <= estimate)) {
    return { ok: false, code: "below_cost" };
  }
  return {
    ok: true,
    creditCharge: price,
    amountUsdEstimate: estimate,
    balanceKind: "sandbox",
  };
}

export function rewriteStartBlock(input: {
  rawText: string;
  scriptLocked: boolean;
  statuses: readonly string[];
}): RewriteStartBlock | null {
  if (input.scriptLocked) return "script_locked";
  if (input.rawText.trim() === "") return "raw_empty";
  if (input.statuses.includes("queued") || input.statuses.includes("running")) {
    return "rewrite_running";
  }
  if (input.statuses.includes("recoverable")) return "recoverable";
  return null;
}

export function rewritePhaseFor(input: {
  rawText: string;
  scriptLocked: boolean;
  statuses: readonly string[];
}): RewritePhase {
  const block = rewriteStartBlock(input);
  if (block === "rewrite_running") return "running";
  if (block === "recoverable") return "recover";
  if (block === "script_locked" || block === "raw_empty") return "blocked";
  if (input.statuses.includes("succeeded")) return "finished";
  if (block === null) return "start";
  return "blocked";
}
