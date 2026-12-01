import { expect, test } from "vitest";
import { webhookTokenAccepted } from "../../../src/lib/jobs/webhook-token";

test("a webhook token matches only when both sides are the same non-empty string", () => {
  expect(webhookTokenAccepted("configured", "")).toBe(false);
  expect(webhookTokenAccepted("", "configured")).toBe(false);
  expect(webhookTokenAccepted("configured", "other")).toBe(false);
  expect(webhookTokenAccepted("other", "configured")).toBe(false);
  expect(webhookTokenAccepted("configured", "configured")).toBe(true);
});
