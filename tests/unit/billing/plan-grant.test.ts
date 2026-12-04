import { expect, test } from "vitest";
import { grantLengthLabel } from "../../../src/lib/billing/plan-grant";
import { generationRefusal, planAllowsGeneration } from "../../../src/lib/jobs/generation-gate";

const now = new Date("2026-08-24T12:00:00.000Z");

test("a grant length is months, years, or unlimited", () => {
  expect(grantLengthLabel("months", 1)).toBe("1 month");
  expect(grantLengthLabel("months", 6)).toBe("6 months");
  expect(grantLengthLabel("years", 1)).toBe("1 year");
  expect(grantLengthLabel("years", 2)).toBe("2 years");
  expect(grantLengthLabel("unlimited", null)).toBe("Unlimited");
});

test("an open grant allows generation without a paid period", () => {
  expect(
    planAllowsGeneration({ status: null, currentPeriodEnd: null, now, grantOpen: true }),
  ).toBe(true);
  expect(
    planAllowsGeneration({ status: null, currentPeriodEnd: null, now }),
  ).toBe(false);
});

test("an open grant still requires a Grok key", () => {
  expect(
    generationRefusal({
      status: null,
      currentPeriodEnd: null,
      keySaved: false,
      now,
      grantOpen: true,
    }),
  ).toBe("A Grok key is required.");
  expect(
    generationRefusal({
      status: null,
      currentPeriodEnd: null,
      keySaved: true,
      now,
      grantOpen: true,
    }),
  ).toBeNull();
});
