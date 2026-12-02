import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("the carry migration references approved characters without creating them", () => {
  const sql = readFileSync("supabase/migrations/20261202220000_carry_season_facts.sql", "utf8");

  expect(sql).toContain("to_regclass('public.assets')");
  expect(sql).toContain("to_regclass('public.episode_assets')");
  expect(sql).toContain("sheet_approved_at");
  expect(sql).toContain("deleted_at");
  expect(sql).toContain("insert into public.episode_assets");

  expect(sql).not.toContain("insert into public.assets");
  expect(sql).not.toContain("insert into public.asset_files");
  expect(sql).not.toContain("create table public.assets");
  expect(sql).not.toContain("create or replace function public.lock_episode_script");
  expect(sql).not.toContain("create or replace function public.unlock_episode_script");
  expect(sql).not.toContain("ledger_hold");
  expect(sql).not.toContain("prompt_packs");
});
