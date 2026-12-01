import { expect, test } from "vitest";
import { quoteChatDraft, rewriteStartBlock } from "../../../src/lib/jobs/quote";

const open = { rawText: "A street.", scriptLocked: false, statuses: [] as string[] };

test("a missing, non-positive, or at-cost quote is below cost", () => {
  expect(quoteChatDraft(null)).toEqual({ ok: false, code: "below_cost" });
  expect(quoteChatDraft({ creditPrice: 0, latestAmountUsd: null })).toEqual({
    ok: false,
    code: "below_cost",
  });
  expect(quoteChatDraft({ creditPrice: -1, latestAmountUsd: null })).toEqual({
    ok: false,
    code: "below_cost",
  });
  expect(quoteChatDraft({ creditPrice: 0.25, latestAmountUsd: 0.25 })).toEqual({
    ok: false,
    code: "below_cost",
  });
});

test("a price above the estimate quotes sandbox, and a null estimate may continue", () => {
  expect(quoteChatDraft({ creditPrice: 1.5, latestAmountUsd: 0.25 })).toEqual({
    ok: true,
    creditCharge: 1.5,
    amountUsdEstimate: 0.25,
    balanceKind: "sandbox",
  });
  expect(quoteChatDraft({ creditPrice: 1.5, latestAmountUsd: null })).toEqual({
    ok: true,
    creditCharge: 1.5,
    amountUsdEstimate: null,
    balanceKind: "sandbox",
  });
});

test("rewrite start is blocked by a lock, empty raw, and an open or finished rewrite", () => {
  expect(rewriteStartBlock({ ...open, rawText: "   " })).toBe("raw_empty");
  expect(rewriteStartBlock({ ...open, rawText: "", scriptLocked: true })).toBe("script_locked");
  expect(rewriteStartBlock({ ...open, scriptLocked: true })).toBe("script_locked");
  expect(rewriteStartBlock({ ...open, statuses: ["queued"] })).toBe("rewrite_running");
  expect(rewriteStartBlock({ ...open, statuses: ["running"] })).toBe("rewrite_running");
  expect(rewriteStartBlock({ ...open, statuses: ["recoverable"] })).toBe("recoverable");
  expect(rewriteStartBlock({ ...open, statuses: ["succeeded"] })).toBe("rewrite_finished");
  expect(rewriteStartBlock({ ...open, statuses: ["failed"] })).toBeNull();
  expect(rewriteStartBlock(open)).toBeNull();
});
