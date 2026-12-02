import { expect, test } from "vitest";
import {
  applyFakeMuapiResult,
  recoverCreatesDebit,
  rewriteObjectKey,
  shootingScriptFromRewrite,
  type AppliedFakeRewrite,
  type FakeMuapiResult,
} from "../../../src/lib/jobs/muapi-result";

function result(overrides: Partial<FakeMuapiResult> = {}): FakeMuapiResult {
  return {
    status: "completed",
    amountUsd: 0.25,
    refunded: false,
    billed: true,
    outputText: "The roof went quiet.",
    failureReason: null,
    requestId: null,
    ...overrides,
  };
}

test("a completed billed rewrite stores the provider amount and keeps the debit", () => {
  const applied = applyFakeMuapiResult(1.5, result());
  expect(applied.status).toBe("succeeded");
  expect(applied.amountUsd).toBe(0.25);
  expect(applied.voidDebit).toBe(false);
  expect(applied.providerBilled).toBe(true);
});

test("a charge that does not clear the provider cost fails and voids", () => {
  const applied = applyFakeMuapiResult(0.25, result());
  expect(applied.status).toBe("failed");
  expect(applied.failureCode).toBe("below_cost");
  expect(applied.failureReason).toBe("The rewrite price does not clear the provider cost.");
  expect(applied.voidDebit).toBe(true);
  expect(applied.providerBilled).toBe(true);
  expect(applied.amountUsd).toBe(0.25);
});

test("an unbilled or refunded result voids and stores the reason", () => {
  const unbilled = applyFakeMuapiResult(
    1.5,
    result({
      status: "failed",
      billed: false,
      amountUsd: null,
      outputText: null,
      failureReason: "The provider rejected the rewrite.",
    }),
  );
  expect(unbilled.status).toBe("failed");
  expect(unbilled.voidDebit).toBe(true);
  expect(unbilled.providerBilled).toBe(false);
  expect(unbilled.failureReason).toBe("The provider rejected the rewrite.");

  const refunded = applyFakeMuapiResult(1.5, result({ refunded: true, billed: true }));
  expect(refunded.status).toBe("failed");
  expect(refunded.voidDebit).toBe(true);
  expect(refunded.providerBilled).toBe(false);
});

test("a succeeded rewrite keeps the shooting script and other results do not", () => {
  const applied = applyFakeMuapiResult(
    1.5,
    result({ outputText: "INT. ROOM - DAY" }),
  );
  expect(applied.status).toBe("succeeded");
  expect(shootingScriptFromRewrite(applied)).toBe("INT. ROOM - DAY");

  const failed = applyFakeMuapiResult(
    1.5,
    result({
      status: "failed",
      billed: false,
      outputText: "INT. ROOM - DAY",
    }),
  );
  expect(failed.status).toBe("failed");
  expect(shootingScriptFromRewrite(failed)).toBeNull();

  const recoverable = applyFakeMuapiResult(1.5, result({ outputText: null }));
  expect(recoverable.status).toBe("recoverable");
  expect(shootingScriptFromRewrite(recoverable)).toBeNull();

  const blank: AppliedFakeRewrite = {
    status: "succeeded",
    amountUsd: 0.25,
    providerBilled: true,
    failureCode: null,
    failureReason: null,
    outputText: "   ",
    requestId: null,
    voidDebit: false,
  };
  expect(shootingScriptFromRewrite(blank)).toBeNull();
  expect(shootingScriptFromRewrite({ ...blank, outputText: "" })).toBeNull();
  expect(shootingScriptFromRewrite({ ...blank, outputText: null })).toBeNull();
});

test("a billed completion with no text is recoverable and keeps the debit", () => {
  const applied = applyFakeMuapiResult(1.5, result({ outputText: null }));
  expect(applied.status).toBe("recoverable");
  expect(applied.voidDebit).toBe(false);
  expect(applied.providerBilled).toBe(true);
  expect(applied.amountUsd).toBe(0.25);
  expect(recoverCreatesDebit()).toBe(false);
  expect(rewriteObjectKey("org", "project", "episode", "job")).toBe(
    "org/project/episode/job/script.txt",
  );
});
