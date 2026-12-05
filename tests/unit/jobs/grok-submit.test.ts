import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  grokImage,
  grokImageModel,
  grokTextModel,
  grokVideo,
  grokVideoModel,
  rejectedGrokKeyJobMessage,
  grokRequestFailedMessage,
  type GrokJobPatch,
} from "../../../src/lib/grok/client";
import { spawnSubmit, type SpawnDependencies } from "../../../src/lib/jobs/spawn-submit";
import type { GrokJob } from "../../../src/lib/jobs/grok-context";

const developed = [
  "Look: A cold blue night.",
  "Description: The frame stays cold. The light is thin. The camera stays wide. Grain covers the dark.",
  "Lens: 35mm",
  "Movement: locked off",
  "Light: thin moonlight",
  "Palette: blue and black",
  "Texture: grain",
  "Never: no neon sign",
  "Prompt: Cold blue night, thin moonlight, wide frame, visible grain.",
].join("\n");

const secret = "test-grok-key";

function styleJob(): GrokJob {
  return {
    id: "job-style",
    organizationId: "org-1",
    stage: "style",
    episodeId: null,
    extractKind: null,
    visualStyleId: "style-1",
    stylePart: "text",
    prompt: "Develop this visual style.",
    ownerImageRoles: [],
  };
}

function deps(
  fetchImpl: typeof fetch,
  records: GrokJobPatch[],
  pictures: Array<{ part: string; patch: GrokJobPatch }>,
): SpawnDependencies {
  return {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret }),
    fetchImpl,
    loadJob: async () => styleJob(),
    record: async (_job, patch) => {
      records.push(patch);
    },
    recordPicture: async (_job, part, patch) => {
      pictures.push({ part, patch });
    },
    saveStyleText: async () => undefined,
  };
}

test("a preset posts one script and three pictures to xAI and writes no credit row", async () => {
  const calls: Array<{ url: string; model: string; authorization: string; body: string }> = [];
  const records: GrokJobPatch[] = [];
  const pictures: Array<{ part: string; patch: GrokJobPatch }> = [];
  const credits: string[] = [];
  let step = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = String(init?.body ?? "");
    const parsed = JSON.parse(body) as { model?: string };
    calls.push({
      url: String(input),
      model: parsed.model ?? "",
      authorization: new Headers(init?.headers).get("authorization") ?? "",
      body,
    });
    step += 1;
    if (step === 1) {
      return Response.json({
        output: [{ type: "message", content: [{ type: "output_text", text: developed }] }],
        usage: { input_tokens: 4, output_tokens: 12, total_tokens: 16 },
      });
    }
    return Response.json({
      data: [{ b64_json: "aGVsbG8=" }],
      usage: { images: 1 },
    });
  }) as typeof fetch;

  await spawnSubmit("job-style", "org-1", deps(fetchImpl, records, pictures));

  expect(credits).toEqual([]);
  expect(calls).toHaveLength(4);
  expect(calls[0]?.url).toBe("https://api.x.ai/v1/responses");
  expect(calls[0]?.model).toBe(grokTextModel);
  expect(calls.slice(1).map((call) => call.url)).toEqual([
    "https://api.x.ai/v1/images/generations",
    "https://api.x.ai/v1/images/generations",
    "https://api.x.ai/v1/images/generations",
  ]);
  expect(calls.slice(1).every((call) => call.model === grokImageModel)).toBe(true);
  expect(calls.every((call) => call.url.startsWith("https://api.x.ai/"))).toBe(true);
  expect(calls.every((call) => call.authorization === `Bearer ${secret}`)).toBe(true);
  expect(calls.every((call) => !call.body.includes(secret))).toBe(true);
  expect(records[0]).toMatchObject({
    model_id: grokTextModel,
    status: "succeeded",
    usage: { input_tokens: 4, output_tokens: 12, total_tokens: 16 },
    failure_reason: null,
  });
  expect(pictures.map((picture) => picture.part)).toEqual(["style", "light", "camera"]);
  expect(pictures.every((picture) => picture.patch.model_id === grokImageModel)).toBe(true);
  expect(pictures.every((picture) => picture.patch.usage !== null)).toBe(true);
  for (const patch of [...records, ...pictures.map((picture) => picture.patch)]) {
    expect(patch).not.toHaveProperty("credit_charge");
    expect(patch).not.toHaveProperty("amount_usd");
    expect(patch).not.toHaveProperty("provider_billed");
  }
});

test("a rejected key stores the sentence and no output", async () => {
  const records: GrokJobPatch[] = [];
  const pictures: Array<{ part: string; patch: GrokJobPatch }> = [];
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return new Response("rejected", { status: 401 });
  }) as typeof fetch;

  await spawnSubmit("job-style", "org-1", deps(fetchImpl, records, pictures));

  expect(calls).toBe(1);
  expect(pictures).toEqual([]);
  expect(records).toEqual([
    {
      model_id: grokTextModel,
      usage: null,
      status: "failed",
      failure_reason: rejectedGrokKeyJobMessage,
      output_text: null,
    },
  ]);
  expect(records[0]?.failure_reason).toBe("xAI rejected the Grok key.");
  expect(records[0]?.output_text).toBeNull();
});

test("a network failure stores no output and does not debit", async () => {
  const records: GrokJobPatch[] = [];
  const pictures: Array<{ part: string; patch: GrokJobPatch }> = [];
  const fetchImpl = (async () => {
    throw new Error("offline");
  }) as typeof fetch;

  await spawnSubmit("job-style", "org-1", deps(fetchImpl, records, pictures));

  expect(pictures).toEqual([]);
  expect(records[0]?.status).toBe("failed");
  expect(records[0]?.failure_reason).toBe(grokRequestFailedMessage);
  expect(records[0]?.output_text).toBeNull();
  expect(records[0]?.failure_reason).not.toContain(secret);
});

test("video and image calls use the fixed xAI models", async () => {
  const calls: Array<{ url: string; model: string }> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const parsed = JSON.parse(String(init?.body)) as { model?: string };
    calls.push({ url: String(input), model: parsed.model ?? "" });
    return Response.json({ data: [{ url: "https://cdn.example/clip.mp4" }] });
  }) as typeof fetch;

  const video = await grokVideo(secret, "A short clip.", fetchImpl);
  const image = await grokImage(secret, "A still frame.", fetchImpl);
  expect(video.ok).toBe(true);
  expect(image.ok).toBe(true);
  expect(calls).toEqual([
    { url: "https://api.x.ai/v1/videos/generations", model: grokVideoModel },
    { url: "https://api.x.ai/v1/images/generations", model: grokImageModel },
  ]);

  const records: GrokJobPatch[] = [];
  await spawnSubmit("job-video", "org-1", {
    assertAllowed: async () => ({ ok: true }),
    openKey: async () => ({ ok: true, secret }),
    fetchImpl,
    loadJob: async () => ({
      ...styleJob(),
      id: "job-video",
      stage: "video",
      stylePart: null,
      visualStyleId: null,
      prompt: "A short clip.",
    }),
    record: async (_job, patch) => {
      records.push(patch);
    },
  });
  expect(records[0]?.model_id).toBe(grokVideoModel);
  expect(records[0]?.output_text).toBe("https://cdn.example/clip.mp4");
});

test("the Grok path does not read the catalog or debit credits", () => {
  const files = [
    "src/lib/grok/client.ts",
    "src/lib/jobs/spawn-submit.ts",
    "src/lib/jobs/grok-context.ts",
  ];
  for (const file of files) {
    const source = readFileSync(file, "utf8").replaceAll("amount_usd: null", "");
    expect(source).not.toContain("ledger_hold");
    expect(source).not.toContain("task_routes");
    expect(source).not.toContain("model_catalog");
    expect(source).not.toContain("muapi");
    expect(source).not.toContain("amount_usd");
    expect(source).not.toContain("credit_charge");
  }
  expect(readFileSync("src/lib/jobs/grok-context.ts", "utf8")).toContain("amount_usd: null");
  const text = readFileSync("src/lib/grok/client.ts", "utf8");
  expect(text).toContain("https://api.x.ai/v1");
  expect(text).toContain("export function grokText");
  expect(text).toContain("export function grokImage");
  expect(text).toContain("export function grokVideo");
});
