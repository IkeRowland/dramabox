import { expect, test } from "vitest";
import {
  grokApiBalanceLabel,
  prepaidBalanceUrl,
  readGrokAccountBalance,
  readPrepaidUsd,
  readRemainingUsd,
  studioGrokBalanceLabel,
  XAI_API_KEY_URL,
} from "../../../src/lib/organizations/grok-key";

const inferenceSecret = "test-grok-key";
const managementSecret = "test-management-key";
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
  const balance = await readGrokAccountBalance(inferenceSecret, null, (async (url, init) => {
    urls.push(String(url));
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${inferenceSecret}`);
    expect(String(url)).not.toContain(inferenceSecret);
    return Response.json({ remaining_balance: 8.2, team_id: teamId });
  }) as typeof fetch);

  expect(balance).toEqual({ ok: true, usd: 8.2 });
  expect(urls).toEqual([XAI_API_KEY_URL]);
});

test("a management key reads the prepaid total and the generation key is not sent there", async () => {
  const calls: Array<{ url: string; authorization: string }> = [];
  const balance = await readGrokAccountBalance(
    inferenceSecret,
    managementSecret,
    (async (url, init) => {
      calls.push({
        url: String(url),
        authorization: new Headers(init?.headers).get("authorization") ?? "",
      });
      if (String(url) === XAI_API_KEY_URL) {
        return Response.json({ team_id: teamId, name: "DramaBox" });
      }
      return Response.json({ total: { val: "-1000" }, changes: [] });
    }) as typeof fetch,
  );

  expect(balance).toEqual({ ok: true, usd: 10 });
  expect(calls[0]).toEqual({ url: XAI_API_KEY_URL, authorization: `Bearer ${inferenceSecret}` });
  expect(calls[1]).toEqual({
    url: prepaidBalanceUrl(teamId),
    authorization: `Bearer ${managementSecret}`,
  });
});

test("a generation key alone does not call billing", async () => {
  const urls: string[] = [];
  const balance = await readGrokAccountBalance(inferenceSecret, null, (async (url) => {
    urls.push(String(url));
    return Response.json({ team_id: teamId });
  }) as typeof fetch);

  expect(balance).toEqual({ ok: false });
  expect(urls).toEqual([XAI_API_KEY_URL]);
});

test("a management key prefers the prepaid total over a key balance", async () => {
  const urls: string[] = [];
  const balance = await readGrokAccountBalance(
    inferenceSecret,
    managementSecret,
    (async (url) => {
      urls.push(String(url));
      if (String(url) === XAI_API_KEY_URL) {
        return Response.json({ remaining_balance: 99, team_id: teamId });
      }
      return Response.json({ total: { val: "-405" } });
    }) as typeof fetch,
  );

  expect(balance).toEqual({ ok: true, usd: 4.05 });
  expect(urls[1]).toBe(prepaidBalanceUrl(teamId));
});

test("a failed prepaid read falls back to the key balance", async () => {
  const balance = await readGrokAccountBalance(inferenceSecret, managementSecret, (async (url) => {
    if (String(url) === XAI_API_KEY_URL) return Response.json({ remaining_balance: 6, team_id: teamId });
    return new Response("no", { status: 401 });
  }) as typeof fetch);

  expect(balance).toEqual({ ok: true, usd: 6 });
});

test("a rejected billing read returns no amount", async () => {
  const balance = await readGrokAccountBalance(inferenceSecret, managementSecret, (async (url) => {
    if (String(url) === XAI_API_KEY_URL) return Response.json({ team_id: teamId });
    return new Response("no", { status: 401 });
  }) as typeof fetch);

  expect(balance).toEqual({ ok: false });
});
