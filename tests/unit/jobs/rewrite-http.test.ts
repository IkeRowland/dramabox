import { expect, test } from "vitest";
import { mapRewriteRpcError, parseRewriteBody } from "../../../src/lib/jobs/rewrite-http";

test("an empty rewrite body parses and unknown fields do not", () => {
  expect(parseRewriteBody({})).toEqual({ ok: true });
  expect(parseRewriteBody({ extra: true }).ok).toBe(false);
  expect(parseRewriteBody({ targetSeconds: 90 }).ok).toBe(false);
  expect(parseRewriteBody({ beats: ["Ada opens the door."] }).ok).toBe(false);
});

test("rewrite rpc failures map to the route status, code, and message", () => {
  expect(mapRewriteRpcError("not_authenticated")).toEqual({
    status: 401,
    code: "unauthenticated",
    message: "You need to sign in.",
  });
  expect(mapRewriteRpcError("forbidden")).toEqual({
    status: 403,
    code: "forbidden",
    message: "You are not in an organization.",
  });
  expect(mapRewriteRpcError("episode_not_found")).toEqual({
    status: 404,
    code: "forbidden",
    message: "That episode could not be found.",
  });
  expect(mapRewriteRpcError("script_locked")).toEqual({
    status: 409,
    code: "validation",
    message: "The script is locked.",
  });
  expect(mapRewriteRpcError("raw_empty")).toEqual({
    status: 409,
    code: "validation",
    message: "Raw content has no text yet.",
  });
  expect(mapRewriteRpcError("beats_not_accepted")).toEqual({
    status: 409,
    code: "validation",
    message: "Accept the beats before Rewrite.",
  });
  expect(mapRewriteRpcError("rewrite_running")).toEqual({
    status: 409,
    code: "validation",
    message: "A rewrite is already running.",
  });
  expect(mapRewriteRpcError("recoverable")).toEqual({
    status: 409,
    code: "recoverable",
    message: "Recover the rewrite before starting another.",
  });
  expect(mapRewriteRpcError("rewrite_finished")).toEqual({
    status: 409,
    code: "validation",
    message: "Rewrite again is not available yet.",
  });
  expect(mapRewriteRpcError("ERROR: below_cost")).toEqual({
    status: 409,
    code: "below_cost",
    message: "The rewrite price does not clear the provider cost.",
  });
  expect(mapRewriteRpcError("balance_insufficient")).toEqual({
    status: 409,
    code: "balance_insufficient",
    message: "The sandbox balance cannot cover this rewrite.",
  });
  expect(mapRewriteRpcError("concurrency_cap")).toEqual({
    status: 409,
    code: "concurrency_cap",
    message: "Too many jobs are already running.",
  });
  expect(mapRewriteRpcError("debit_not_found")).toBeNull();
  expect(mapRewriteRpcError("organization_suspended")).toEqual({
    status: 403,
    code: "organization_suspended",
    message: "This organization is suspended. New jobs and checkout are refused.",
  });
  expect(mapRewriteRpcError("account_suspended")).toEqual({
    status: 403,
    code: "account_suspended",
    message: "This account is suspended. Your sign-in stays valid, and new jobs are refused.",
  });
});
