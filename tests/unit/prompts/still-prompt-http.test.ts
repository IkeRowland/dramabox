import { expect, test } from "vitest";
import { applyFakeExtractResult } from "../../../src/lib/assets/extract-bind";
import { mapStillPromptRpcError, parseStillPromptBody } from "../../../src/lib/jobs/still-prompt-http";
import { applyFakeMuapiResult, type FakeMuapiResult } from "../../../src/lib/jobs/muapi-result";
import { applyFakeStillPromptResult } from "../../../src/lib/prompts/build";

const episodeId = "00000000-0000-4000-8000-000000000001";
const assetId = "00000000-0000-4000-8000-000000000002";

const emptyResult: FakeMuapiResult = {
  status: "completed",
  amountUsd: 0.25,
  refunded: false,
  billed: true,
  outputText: "   ",
  failureReason: null,
  requestId: "req-1",
};

test("the still-prompt body accepts one asset and rejects an unknown field", () => {
  expect(parseStillPromptBody({ episodeId, assetId })).toEqual({
    ok: true,
    episodeId,
    assetId,
  });
  expect(parseStillPromptBody({ episodeId, assetId, kind: "character" })).toEqual({ ok: false });
});

test("still-prompt errors use the task sentences", () => {
  expect(mapStillPromptRpcError("script_unlocked")).toEqual({
    status: 409,
    code: "script_unlocked",
    message: "The script is not locked. A still prompt comes after a locked script.",
  });
  expect(mapStillPromptRpcError("script_empty")).toEqual({
    status: 409,
    code: "validation",
    message: "The locked script is empty.",
  });
  expect(mapStillPromptRpcError("asset_not_found")).toEqual({
    status: 404,
    code: "forbidden",
    message: "That asset could not be found.",
  });
  expect(mapStillPromptRpcError("blank_visual_style")).toEqual({
    status: 409,
    code: "validation",
    message: "The project has no visual-style fragment.",
  });
  expect(mapStillPromptRpcError("prompt_running")).toEqual({
    status: 409,
    code: "validation",
    message: "That still prompt is already running.",
  });
  expect(mapStillPromptRpcError("recoverable")).toEqual({
    status: 409,
    code: "recoverable",
    message: "Recover the still prompt before starting another.",
  });
  expect(mapStillPromptRpcError("below_cost")).toEqual({
    status: 409,
    code: "below_cost",
    message: "The still-prompt price does not clear the provider cost.",
  });
  expect(mapStillPromptRpcError("balance_insufficient")).toEqual({
    status: 409,
    code: "balance_insufficient",
    message: "The sandbox balance cannot cover this still prompt.",
  });
  expect(mapStillPromptRpcError("concurrency_cap")).toEqual({
    status: 409,
    code: "concurrency_cap",
    message: "Too many jobs are already running.",
  });
  expect(mapStillPromptRpcError("not_authenticated")).toEqual({
    status: 401,
    code: "unauthenticated",
    message: "You need to sign in.",
  });
  expect(mapStillPromptRpcError("forbidden")).toEqual({
    status: 403,
    code: "forbidden",
    message: "You are not in an organization.",
  });
  expect(mapStillPromptRpcError("episode_not_found")).toEqual({
    status: 404,
    code: "forbidden",
    message: "That episode could not be found.",
  });
  expect(mapStillPromptRpcError("Decide the open facts first. hair")).toEqual({
    status: 409,
    code: "validation",
    message: "Decide the open facts first. hair",
  });
});

test("an empty billed still prompt stays recoverable and a passage succeeds", () => {
  const rewriteBefore = applyFakeMuapiResult(1.5, emptyResult);
  const propBefore = applyFakeExtractResult("prop", 1.5, emptyResult);

  const empty = applyFakeStillPromptResult(1.5, emptyResult);
  expect(empty.status).toBe("recoverable");
  expect(empty.voidDebit).toBe(false);

  const filled = applyFakeStillPromptResult(1.5, {
    ...emptyResult,
    outputText: "A front-face close-up and three equal-height full-body views.",
  });
  expect(filled.status).toBe("succeeded");
  expect(filled.voidDebit).toBe(false);

  expect(applyFakeMuapiResult(1.5, emptyResult)).toEqual(rewriteBefore);
  expect(applyFakeExtractResult("prop", 1.5, emptyResult)).toEqual(propBefore);
  expect(rewriteBefore.status).toBe("recoverable");
  expect(propBefore.status).toBe("succeeded");
  expect(propBefore.voidDebit).toBe(false);
});
