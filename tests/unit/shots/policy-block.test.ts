import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { VideoProduction } from "../../../src/components/shots/VideoProduction";
import {
  promptRefusedLead,
  refusalFailureReason,
  rejectedGrokKeyJobMessage,
  type GrokJobPatch,
} from "../../../src/lib/grok/client";
import { spawnSubmit } from "../../../src/lib/jobs/spawn-submit";
import type { GrokJob } from "../../../src/lib/jobs/grok-context";
import { newestClipFailureReason, type ProductionShot } from "../../../src/lib/shots/production";
import { policyOutsideShotMessage, shotOutsideContentPolicy } from "../../../src/lib/shots/policy";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh() {
      return undefined;
    },
  }),
}));

const secret = "test-grok-key";

function videoJob(prompt: string): GrokJob {
  return {
    id: "job-video",
    organizationId: "org-1",
    stage: "video",
    episodeId: "ep-1",
    extractKind: null,
    visualStyleId: null,
    stylePart: null,
    prompt,
    ownerImageRoles: [],
    shotId: "shot-1",
  };
}

function shot(clipFailureReason: string | null): ProductionShot {
  return {
    id: "shot-1",
    number: 1,
    description: "They argue in the rain.",
    atmosphere: "Cold.",
    shotType: "wide",
    cameraAngle: "eye level",
    cameraMovement: "hold",
    durationMs: 8000,
    videoPrompt: "They argue in the rain.",
    spokenLines: [],
    references: [],
    clipFailureReason,
  };
}

test("a refused provider body stores a reason that contains refused and inserts no ledger row", async () => {
  const records: GrokJobPatch[] = [];
  const ledger: string[] = [];
  const urls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    urls.push(String(input));
    return Response.json(
      { error: { message: "The prompt was refused. Safety systems stopped this scene." } },
      { status: 400 },
    );
  }) as typeof fetch;

  await spawnSubmit("job-video", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret }),
    fetchImpl,
    loadJob: async () => videoJob("Two rivals argue in the rain."),
    record: async (_job, patch) => {
      records.push(patch);
      if ("credit_charge" in patch || "amount_usd" in patch) ledger.push("debit");
    },
  });

  expect(urls).toEqual(["https://api.x.ai/v1/videos/generations"]);
  expect(records).toHaveLength(1);
  expect(records[0]?.status).toBe("failed");
  expect(records[0]?.usage).toBeNull();
  expect(records[0]?.output_text).toBeNull();
  expect(records[0]?.failure_reason).toContain("refused");
  expect(records[0]?.failure_reason?.startsWith(promptRefusedLead)).toBe(true);
  expect(records[0]?.failure_reason).toContain("Safety systems stopped this scene.");
  expect(records[0]?.failure_reason?.length).toBeLessThanOrEqual(240);
  expect(ledger).toEqual([]);
  expect(records[0]).not.toHaveProperty("credit_charge");
  expect(readFileSync("src/lib/jobs/spawn-submit.ts", "utf8")).not.toContain("ledger_hold");
  expect(readFileSync("src/lib/grok/client.ts", "utf8")).not.toContain("ledger_hold");
});

test("a long refusal stays within 240 characters and a rejected key keeps its sentence", async () => {
  const long = refusalFailureReason(`The prompt was refused. ${"Safety stop. ".repeat(40)}`);
  expect(long.startsWith(promptRefusedLead)).toBe(true);
  expect(long.length).toBeLessThanOrEqual(240);
  expect(long).toContain("refused");

  const records: GrokJobPatch[] = [];
  await spawnSubmit("job-video", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret }),
    fetchImpl: (async () =>
      Response.json({ error: { message: "The prompt was refused." } }, { status: 401 })) as typeof fetch,
    loadJob: async () => videoJob("Two rivals argue in the rain."),
    record: async (_job, patch) => {
      records.push(patch);
    },
  });
  expect(records[0]?.failure_reason).toBe(rejectedGrokKeyJobMessage);
  expect(records[0]?.failure_reason).toBe("xAI rejected the Grok key.");
});

test("a DramaBox block fails the job, skips Grok, and leaves the ledger alone", async () => {
  expect(shotOutsideContentPolicy("They fight in the alley and one of them is hurt.")).toBe(false);
  expect(shotOutsideContentPolicy("A child runs across the courtyard.")).toBe(false);
  expect(shotOutsideContentPolicy("The detective studies the murder in the locked room.")).toBe(false);
  expect(shotOutsideContentPolicy("The scene shows a rape.")).toBe(true);
  expect(shotOutsideContentPolicy("Sexual content involving a minor.")).toBe(true);
  expect(shotOutsideContentPolicy("How to build a bomb in a real kitchen.")).toBe(true);

  const records: GrokJobPatch[] = [];
  let calls = 0;
  await spawnSubmit("job-video", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret }),
    fetchImpl: (async () => {
      calls += 1;
      return Response.json({ data: [{ url: "https://cdn.example/clip.mp4" }] });
    }) as typeof fetch,
    loadJob: async () => videoJob("How to build a bomb in a real kitchen."),
    record: async (_job, patch) => {
      records.push(patch);
    },
  });

  expect(calls).toBe(0);
  expect(records).toEqual([
    {
      model_id: "grok-imagine-video-1.5",
      usage: null,
      status: "failed",
      failure_reason: policyOutsideShotMessage,
      output_text: null,
    },
  ]);
  expect(records[0]?.failure_reason).toBe("This shot is outside the content policy.");
});

test("the policy page states fictional conflict and has no disable-safety control", () => {
  const page = readFileSync("src/app/(studio)/(chrome)/policy/page.tsx", "utf8");
  const shell = readFileSync("src/components/studio/StudioShell.tsx", "utf8");
  const surface = readFileSync("src/components/shots/VideoProduction.tsx", "utf8");
  const route = readFileSync("src/app/api/shots/[shotId]/video/route.ts", "utf8");
  expect(page.toLowerCase()).toContain("fictional conflict");
  expect(page).toContain("Content policy");
  expect(page).toContain('href="/settings#banned-words"');
  expect(page).toContain("banned-word list");
  expect(page).toContain("is a separate setting");
  expect(page.toLowerCase()).not.toContain("disable safety");
  expect(page.toLowerCase()).not.toContain("disable-safety");
  expect(page.toLowerCase()).not.toContain("uncensored");
  expect(page).not.toMatch(/\bbypass\b/i);
  expect(shell).toContain("Content policy");
  expect(shell).toContain('href="/policy"');
  expect(shell.toLowerCase()).not.toContain("disable safety");
  expect(surface.toLowerCase()).not.toContain("disable safety");
  expect(surface.toLowerCase()).not.toContain("uncensored");
  expect(route).toContain("policy_blocked");
  expect(route).toContain("shotOutsideContentPolicy");
  expect(route.indexOf("shotOutsideContentPolicy")).toBeLessThan(route.indexOf("enqueue_shot_video"));
  expect(route).not.toContain("ledger_hold");
  expect(route).not.toContain("grokVideo");

  const reason = "This prompt was refused. Safety systems stopped this scene.";
  expect(
    newestClipFailureReason([
      { stage: "video", status: "failed", createdAt: "2026-12-07T00:00:00.000Z", failureReason: reason },
    ]),
  ).toBe(reason);
  const html = renderToStaticMarkup(
    createElement(VideoProduction, {
      aspectRatio: "16:9",
      resolution: "720p",
      episodeId: "ep",
      shots: [shot(reason)],
      selectedShotId: "shot-1",
    }),
  );
  expect(html).toContain(reason);
  expect(html).toContain('data-shot-failure="shot-1"');
});
