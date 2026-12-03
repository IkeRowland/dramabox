import { expect, test } from "vitest";
import { organizationExportCsv, organizationExportHeader } from "../../../src/lib/operations/csv";
import { operationsPeriod } from "../../../src/lib/operations/period";
import { webhookEventType } from "../../../src/lib/operations/webhook-event";

test("the default period is the last seven UTC days, and an inverted range is swapped", () => {
  const now = new Date("2026-12-03T12:00:00.000Z");
  expect(operationsPeriod({ now })).toEqual({
    from: "2026-11-27",
    to: "2026-12-03",
    start: "2026-11-27T00:00:00.000Z",
    end: "2026-12-04T00:00:00.000Z",
  });
  expect(operationsPeriod({ from: "2026-12-03", to: "2026-12-01", now })).toMatchObject({
    from: "2026-12-01",
    to: "2026-12-03",
    start: "2026-12-01T00:00:00.000Z",
    end: "2026-12-04T00:00:00.000Z",
  });
  expect(operationsPeriod({ from: "yesterday", to: "2026-02-31", now })).toMatchObject({
    from: "2026-11-27",
    to: "2026-12-03",
  });
});

test("an organization export has ids, times, amounts, statuses, and reasons, and no secret column", () => {
  const header = organizationExportHeader.split(",");
  expect(header).toEqual([
    "record",
    "id",
    "organization_id",
    "job_id",
    "created_at",
    "updated_at",
    "amount_usd",
    "credits",
    "balance_kind",
    "status",
    "stage",
    "kind",
    "posted",
    "reason",
  ]);
  expect(header.join(",")).not.toMatch(/secret|api_key|muapi|paystack|token|endpoint|body/i);
  const csv = organizationExportCsv({
    jobs: [
      {
        id: "job-1",
        organizationId: "org-1",
        createdAt: "2026-12-03T00:00:00.000Z",
        updatedAt: "2026-12-03T01:00:00.000Z",
        amountUsd: "1.25",
        credits: "4",
        balanceKind: "live",
        status: "failed",
        stage: "video",
        reason: 'provider said "no", try later',
      },
    ],
    ledger: [
      {
        id: "entry-1",
        organizationId: "org-1",
        jobId: "job-1",
        createdAt: "2026-12-03T00:00:00.000Z",
        credits: "4",
        balanceKind: "live",
        kind: "debit",
        posted: true,
        reason: "=cmd",
      },
    ],
  });
  expect(csv.startsWith(`${organizationExportHeader}\n`)).toBe(true);
  expect(csv).toContain("job-1");
  expect(csv).toContain("2026-12-03T00:00:00.000Z");
  expect(csv).toContain("1.25");
  expect(csv).toContain("failed");
  expect(csv).toContain('"provider said ""no"", try later"');
  expect(csv).toContain("'=cmd");
  expect(csv).not.toMatch(/secret|api_key|muapi|paystack|endpoint/i);
});

test("a webhook event type is a short label, and a body is not kept", () => {
  expect(webhookEventType('{"event":"job.completed","key":"sk-live-secret"}')).toBe("job.completed");
  expect(webhookEventType('{"event_type":"charge.success"}')).toBe("charge.success");
  expect(webhookEventType('{"type":"video.done"}')).toBe("video.done");
  expect(webhookEventType("sk-live-secret-value")).toBe("unknown");
  expect(webhookEventType('{"event":"has spaces"}')).toBe("unknown");
  expect(webhookEventType('{"event":""}')).toBe("unknown");
  expect(webhookEventType("")).toBe("unknown");
});
