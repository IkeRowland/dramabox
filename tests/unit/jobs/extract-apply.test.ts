import { expect, test } from "vitest";
import { applyGrokExtractResult, extractApplyPlan } from "../../../src/lib/jobs/grok-context";

const body = ["Character: Lin Xiaoyu", "Role: protagonist", "Appearance: A calm face.", "Styling: A grey coat."].join(
  "\n",
);

test("a fake extract body writes one character and inserts no ledger row", async () => {
  const assets: string[] = [];
  const ledger: string[] = [];
  const plan = extractApplyPlan("character", body, [], []);
  expect(plan?.writes).toHaveLength(1);
  expect(plan?.writes[0]).toMatchObject({ action: "insert", kind: "character", name: "Lin Xiaoyu" });

  const ok = await applyGrokExtractResult(
    {
      rpc: async (fn, args) => {
        if (fn !== "apply_extract_result") {
          ledger.push(fn);
          return { error: { message: fn } };
        }
        if (args.void_debit !== false || args.provider_billed !== false || args.amount_usd !== null) {
          ledger.push("debit");
          return { error: { message: "debit" } };
        }
        for (const write of args.writes) {
          if (write.action === "insert" && write.kind === "character") assets.push(write.name);
        }
        return { error: null };
      },
    },
    "job-1",
    plan!,
  );

  expect(ok).toBe(true);
  expect(assets).toEqual(["Lin Xiaoyu"]);
  expect(ledger).toEqual([]);
});
