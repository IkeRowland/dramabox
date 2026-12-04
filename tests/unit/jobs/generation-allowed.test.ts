import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { OwnSubscription } from "../../../src/lib/billing/subscription";
import {
  assertGenerationAllowed,
  type GenerationReaders,
} from "../../../src/lib/jobs/generation-allowed";
import {
  developConfirmCopy,
  grokBillConfirmCopy,
  grokKeyRequiredMessage,
  planRequiredMessage,
  rewriteConfirmCopy,
} from "../../../src/lib/jobs/generation-gate";

const now = new Date("2026-06-01T00:00:00.000Z");
const future = "2026-07-01T00:00:00.000Z";
const past = "2026-05-01T00:00:00.000Z";

function readers(subscription: OwnSubscription | null, keySaved: boolean): GenerationReaders {
  return {
    now,
    readSubscription: async () => subscription,
    readKeySaved: async () => keySaved,
  };
}

function plan(
  status: OwnSubscription["status"],
  currentPeriodEnd: string | null,
  interval: OwnSubscription["interval"] = "monthly",
): OwnSubscription {
  return { interval, status, currentPeriodEnd };
}

test("a missing plan, a missing key, both, and a past-due plan refuse before a job is inserted", async () => {
  const noPlan = await assertGenerationAllowed("org", readers(null, true));
  expect(noPlan).toEqual({ ok: false, message: planRequiredMessage });

  const noKey = await assertGenerationAllowed("org", readers(plan("active", future), false));
  expect(noKey).toEqual({ ok: false, message: grokKeyRequiredMessage });

  const both = await assertGenerationAllowed("org", readers(null, false));
  expect(both).toEqual({
    ok: false,
    message: `${planRequiredMessage} ${grokKeyRequiredMessage}`,
  });

  const pastDue = await assertGenerationAllowed("org", readers(plan("past_due", future), true));
  expect(pastDue).toEqual({ ok: false, message: planRequiredMessage });

  const incomplete = await assertGenerationAllowed("org", readers(plan("incomplete", null), true));
  expect(incomplete).toEqual({ ok: false, message: planRequiredMessage });

  const ended = await assertGenerationAllowed("org", readers(plan("cancelled", past), true));
  expect(ended).toEqual({ ok: false, message: planRequiredMessage });

  let inserted = 0;
  for (const refused of [noPlan, noKey, both, pastDue]) {
    if (!refused.ok) continue;
    inserted += 1;
  }
  expect(inserted).toBe(0);
});

test("an active plan with a saved key is allowed and does not call xAI", async () => {
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return new Response(null, { status: 500 });
  }) as typeof fetch;

  try {
    const active = await assertGenerationAllowed("org", readers(plan("active", future), true));
    const cancelled = await assertGenerationAllowed(
      "org",
      readers(plan("cancelled", future, "annual"), true),
    );
    expect(active).toEqual({ ok: true });
    expect(cancelled).toEqual({ ok: true });
    expect(calls).toEqual([]);
  } finally {
    globalThis.fetch = original;
  }

  const gate = readFileSync("src/lib/jobs/generation-allowed.ts", "utf8");
  const decision = readFileSync("src/lib/jobs/generation-gate.ts", "utf8");
  expect(gate).not.toContain("api.x.ai");
  expect(gate).not.toContain("openOrganizationGrokKey");
  expect(gate).not.toContain("checkOrganizationGrokKey");
  expect(decision).not.toContain("fetch(");
});

test("enqueue paths ask the gate before inserting a job, and confirm copy names the Grok account", () => {
  const paths: Array<[string, string]> = [
    ["src/app/api/episodes/[episodeId]/rewrite/route.ts", 'rpc("enqueue_rewrite"'],
    ["src/app/api/episodes/[episodeId]/beats/route.ts", 'rpc("enqueue_beats"'],
    ["src/app/api/episodes/[episodeId]/storyboard/route.ts", 'rpc("enqueue_storyboard"'],
    ["src/app/api/projects/[projectId]/extract/route.ts", 'rpc("enqueue_extract"'],
    ["src/app/api/projects/[projectId]/still-prompt/route.ts", 'rpc("enqueue_still_prompt"'],
    ["src/app/(studio)/(chrome)/settings/actions.ts", 'rpc("enqueue_style_develop"'],
    ["src/lib/jobs/spawn-submit.ts", "MODAL_TOKEN_ID"],
  ];

  for (const [file, later] of paths) {
    const source = readFileSync(file, "utf8");
    const gate = source.indexOf("assertGenerationAllowed");
    const insert = source.indexOf(later);
    expect(gate).toBeGreaterThan(-1);
    expect(insert).toBeGreaterThan(gate);
    expect(source).not.toContain("api.x.ai");
  }

  const rewrite = readFileSync("src/components/script/ScriptColumn.tsx", "utf8");
  const develop = readFileSync(
    "src/app/(studio)/(chrome)/settings/develop-visual-style-form.tsx",
    "utf8",
  );
  const settings = readFileSync("src/app/(studio)/(chrome)/settings/page.tsx", "utf8");
  expect(grokBillConfirmCopy).toBe("xAI bills your Grok account.");
  expect(rewriteConfirmCopy).toBe("Rewrite with Grok 4.7. xAI bills your Grok account.");
  expect(developConfirmCopy).toBe(
    "Develop with Grok 4.7 and Grok Imagine Image 2.0. xAI bills your Grok account.",
  );
  expect(rewrite).toContain("rewriteConfirmCopy");
  expect(rewrite).not.toMatch(/credit/i);
  expect(develop).toContain("developConfirmCopy");
  expect(develop).not.toContain("textPrice");
  expect(develop).not.toContain("picturePrice");
  expect(develop).not.toContain("price");
  expect(develop).not.toMatch(/credit/i);
  expect(settings).not.toContain("model_catalog");
  expect(settings).not.toContain("task_routes");
});
