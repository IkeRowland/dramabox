import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  liveEnqueueDecision,
  liveGenerationPausedMessage,
} from "../../../src/lib/jobs/live-enqueue";
import { mapRewriteRpcError } from "../../../src/lib/jobs/rewrite-http";

test("a live pause blocks a new live job and does not block a sandbox job", () => {
  expect(liveEnqueueDecision({ balanceKind: "live", paused: true })).toEqual({
    ok: false,
    message: "Live generation is paused.",
  });
  expect(liveGenerationPausedMessage).toBe("Live generation is paused.");
  expect(liveEnqueueDecision({ balanceKind: "sandbox", paused: true })).toEqual({ ok: true });
  expect(liveEnqueueDecision({ balanceKind: "live", paused: false })).toEqual({ ok: true });
  expect(liveEnqueueDecision({ balanceKind: "sandbox", paused: false })).toEqual({ ok: true });
  expect(mapRewriteRpcError("live_generation_paused")).toEqual({
    status: 409,
    code: "validation",
    message: "Live generation is paused.",
  });
});

test("the jobs pages do not submit a job to a provider", () => {
  const list = readFileSync("src/app/(admin)/admin/jobs/page.tsx", "utf8");
  const detail = readFileSync("src/app/(admin)/admin/jobs/[jobId]/page.tsx", "utf8");
  const shell = readFileSync("src/components/studio/StudioShell.tsx", "utf8");
  for (const source of [list, detail]) {
    expect(source).not.toContain("spawnSubmit");
    expect(source).not.toContain("enqueue");
    expect(source).not.toContain("muapi");
    expect(source).not.toContain("fetch(");
    expect(source).not.toContain("Generate");
    expect(source).not.toContain("Retry");
    expect(source).not.toContain("Submit");
    expect(source).not.toContain("/api/jobs/");
  }
  expect(shell).toContain("liveGenerationPausedMessage");
});

test("pause refuses only a new live insert and stores no webhook body", () => {
  const migration = readFileSync(
    "supabase/migrations/20261203140000_operations_console.sql",
    "utf8",
  );
  expect(migration).toContain("live_generation_paused");
  expect(migration).toContain("new.balance_kind = 'live'");
  expect(migration).toContain("before insert on public.jobs");
  expect(migration).not.toMatch(/update\s+public\.jobs/i);
  expect(migration).not.toMatch(/delete\s+from\s+public\.jobs/i);
  expect(migration).toContain("check (source in ('muapi', 'paystack'))");
  expect(migration).not.toContain("raw_body");
  expect(migration).not.toContain("paystack_reference");
  expect(migration).not.toContain("muapi_request_id");
  expect(migration).toContain("'live_generation.pause'");
  expect(migration).toContain("'live_generation.resume'");
  expect(migration).toContain("'organization.export'");
  const recorder = readFileSync("src/lib/operations/record-webhook-receipt.ts", "utf8");
  expect(recorder).toContain("event_type: eventType");
  expect(recorder).not.toContain("raw");
  expect(recorder).not.toMatch(/payload|signature|secret/i);
});
