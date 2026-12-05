import { expect, test } from "vitest";
import {
  grokApiBalanceLabel,
  readGrokAccountBalance,
  readPrepaidUsd,
  readRemainingUsd,
  studioGrokBalanceLabel,
  XAI_API_KEY_URL,
} from "../../../src/lib/organizations/grok-key";

const secret = "test-grok-key";
const teamId = "5ea6f6bd-7815-4b8a-9135-28b2d7ba6722";

test("a remaining balance is dollars and a prepaid total is negated cents", () => {
  expect(readRemainingUsd({ remaining_balance: "12.5" })).toBe(12.5);
  expect(readRemainingUsd({ remaining_balance: 0 })).toBe(0);
  expect(readRemainingUsd({ name: "key" })).toBeNull();
  expect(readPrepaidUsd({ total: { val: "-2317" } })).toBe(23.17);
  expect(readPrepaidUsd({ total: { val: "0" } })).toBe(0);
  expect(grokApiBalanceLabel(23.17)).toBe("Grok API Balance: $23.17");
  expect(studioGrokBalanceLabel(23.17)).toBe("Grok Bal: $23.17");
  expect(grokApiBalanceLabel(-1.5)).toBe("Grok API Balance: -$1.50");
});

test("the account read uses the key info balance and does not call billing", async () => {
  const urls: string[] = [];
  const balance = await readGrokAccountBalance(secret, (async (url, init) => {
    urls.push(String(url));
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${secret}`);
    expect(String(url)).not.toContain(secret);
    return Response.json({ remaining_balance: 8.2, team_id: teamId });
  }) as typeof fetch);

  expect(balance).toEqual({ ok: true, usd: 8.2 });
  expect(urls).toEqual([XAI_API_KEY_URL]);
});

test("a key without a remaining balance reads the prepaid total", async () => {
  const urls: string[] = [];
  const balance = await readGrokAccountBalance(secret, (async (url) => {
    urls.push(String(url));
    if (String(url) === XAI_API_KEY_URL) {
      return Response.json({ team_id: teamId, name: "DramaBox" });
    }
    return Response.json({ total: { val: "-1000" }, changes: [] });
  }) as typeof fetch);

  expect(balance).toEqual({ ok: true, usd: 10 });
  expect(urls[1]).toBe(`https://management-api.x.ai/v1/billing/teams/${teamId}/prepaid/balance`);
});

test("a rejected billing read returns no amount", async () => {
  const balance = await readGrokAccountBalance(secret, (async (url) => {
    if (String(url) === XAI_API_KEY_URL) return Response.json({ team_id: teamId });
    return new Response("no", { status: 401 });
  }) as typeof fetch);

  expect(balance).toEqual({ ok: false });
});
