import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { isPostedGrokStage } from "../../../src/lib/jobs/grok-context";

test("a still prompt is a Grok text job and does not debit credits", () => {
  const sql = readFileSync("supabase/migrations/20261205140000_grok_still_prompt.sql", "utf8");
  expect(sql).toContain("create or replace function public.enqueue_still_prompt");
  expect(sql).toContain("'grok-4.7'");
  expect(sql).toContain("credit_charge");
  expect(sql).not.toContain("ledger_hold");
  expect(sql).not.toContain("model_catalog");
  expect(sql).not.toContain("task_routes");
  expect(isPostedGrokStage("prompt")).toBe(true);
});
