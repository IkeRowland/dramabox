import { expect, test } from "vitest";
import { applyFakeExtractResult } from "../../../src/lib/assets/extract-bind";
import { mapExtractRpcError, parseExtractBody } from "../../../src/lib/jobs/extract-http";
import { applyFakeMuapiResult, type FakeMuapiResult } from "../../../src/lib/jobs/muapi-result";

const episodeId = "00000000-0000-4000-8000-000000000001";

const emptyResult: FakeMuapiResult = {
  status: "completed",
  amountUsd: 0.25,
  refunded: false,
  billed: true,
  outputText: "   ",
  failureReason: null,
  requestId: "req-1",
};

test("the extract body accepts one kind and rejects anything else", () => {
  expect(parseExtractBody({ episodeId, kind: "character" })).toEqual({
    ok: true,
    episodeId,
    kind: "character",
  });
  expect(parseExtractBody({ episodeId, kind: "character", extra: true })).toEqual({ ok: false });
  expect(parseExtractBody({ episodeId, kind: "sheet" })).toEqual({ ok: false });
});

test("extract errors use the episode sentences", () => {
  expect(mapExtractRpcError("script_unlocked")).toEqual({
    status: 409,
    code: "script_unlocked",
    message: "The script is not locked. Extraction comes after a locked script.",
  });
  expect(mapExtractRpcError("script_empty")).toEqual({
    status: 409,
    code: "validation",
    message: "The locked script is empty.",
  });
  expect(mapExtractRpcError("invalid_kind")).toEqual({
    status: 400,
    code: "validation",
    message: "Check the text and try again.",
  });
  expect(mapExtractRpcError("extract_running")).toEqual({
    status: 409,
    code: "validation",
    message: "That extraction is already running.",
  });
  expect(mapExtractRpcError("recoverable")).toEqual({
    status: 409,
    code: "recoverable",
    message: "Recover the extraction before starting another.",
  });
  expect(mapExtractRpcError("below_cost")).toEqual({
    status: 409,
    code: "below_cost",
    message: "The extraction price does not clear the provider cost.",
  });
  expect(mapExtractRpcError("balance_insufficient")).toEqual({
    status: 409,
    code: "balance_insufficient",
    message: "The sandbox balance cannot cover this extraction.",
  });
  expect(mapExtractRpcError("concurrency_cap")).toEqual({
    status: 409,
    code: "concurrency_cap",
    message: "Too many jobs are already running.",
  });
  expect(mapExtractRpcError("not_authenticated")).toEqual({
    status: 401,
    code: "unauthenticated",
    message: "You need to sign in.",
  });
  expect(mapExtractRpcError("forbidden")).toEqual({
    status: 403,
    code: "forbidden",
    message: "You are not in an organization.",
  });
  expect(mapExtractRpcError("episode_not_found")).toEqual({
    status: 404,
    code: "forbidden",
    message: "That episode could not be found.",
  });
});

test("an empty prop result succeeds and an empty character result stays recoverable", () => {
  const prop = applyFakeExtractResult("prop", 1.5, emptyResult);
  expect(prop.status).toBe("succeeded");
  expect(prop.voidDebit).toBe(false);

  const character = applyFakeExtractResult("character", 1.5, emptyResult);
  expect(character.status).toBe("recoverable");
  expect(character.voidDebit).toBe(false);

  const rewrite = applyFakeMuapiResult(1.5, emptyResult);
  expect(rewrite.status).toBe("recoverable");
  expect(rewrite.voidDebit).toBe(false);
});
