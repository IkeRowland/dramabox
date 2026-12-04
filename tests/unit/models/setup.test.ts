import { expect, test } from "vitest";
import { buildChatBody } from "../../../src/lib/jobs/catalog";
import { connectProviderModel } from "../../../src/lib/models/connect";
import {
  grokCall,
  muapiKeyMode,
  pickModel,
  promptTemplate,
  type ListedModel,
} from "../../../src/lib/models/setup";
import { customerCredits, grokStartingQuote } from "../../../src/lib/billing/markup";
import { BUILT_IN_ORDER } from "../../../src/lib/providers/credentials";

test("a 50 percent markup turns provider USD into cent credits", () => {
  expect(customerCredits(0.04, 50)).toBe(6);
  expect(customerCredits(0.008, 50)).toBe(1.2);
  expect(grokStartingQuote("grok-4.7", "chat")).toEqual({
    usd: 0.008,
    unit: "1,000 input tokens and 1,000 output tokens",
  });
  expect(grokStartingQuote("grok-imagine-image-2.0", "image")?.usd).toBe(0.04);
  expect(grokStartingQuote("grok-4.7", "lipsync")).toBeNull();
});

test("a chat template still builds a prompt body", () => {
  const template = promptTemplate("grok-4.7", "https://api.x.ai/v1/responses");
  expect(buildChatBody(template, "Once upon a time.")).toEqual({ prompt: "Once upon a time." });
});

test("MuAPI key info distinguishes sandbox from production", () => {
  expect(muapiKeyMode({ environment: "sandbox", is_test: true })).toBe("sandbox");
  expect(muapiKeyMode({ data: { environment: "production", is_test: false } })).toBe("production");
  expect(muapiKeyMode({ name: "missing" })).toBeNull();
});

test("Grok chat prefers grok-4.7 and skips image and video models", () => {
  const call = grokCall("https://api.x.ai/v1", "chat");
  const models: ListedModel[] = [
    { id: "grok-imagine-image", endpoint: call ?? "", modality: "image", promptOnly: false, costUsd: 0.02, unit: "one 1K image" },
    { id: "grok-4.7", endpoint: call ?? "", modality: "chat", promptOnly: true, costUsd: null, unit: null },
    { id: "latest", endpoint: call ?? "", modality: "chat", promptOnly: true, costUsd: null, unit: null },
    { id: "grok-video", endpoint: call ?? "", modality: "video", promptOnly: false, costUsd: 0.05, unit: "1 second at 480p" },
  ];
  expect(pickModel(models, "chat")?.id).toBe("grok-4.7");
  expect(pickModel(models, "lipsync")).toBeNull();
  expect(grokCall("https://api.x.ai/v1", "lipsync")).toBeNull();
  expect(BUILT_IN_ORDER).not.toContain("fal");
});

test("MuAPI and xAI Grok accept a key and store the call for that modality", async () => {
  const fetchImpl = async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.endsWith("/api/v1/key/info")) {
      return Response.json({ environment: "sandbox", is_test: true });
    }
    if (url.endsWith("/api/v1/models")) {
      return Response.json([
        {
          name: "router",
          endpoint: "/api/v1/generate",
          category: "Text to Text",
          group_of: "text",
          family: "llm",
          is_enabled: true,
          is_coming_soon: false,
          required_fields: ["prompt"],
        },
      ]);
    }
    if (url.endsWith("/v1/models")) {
      return Response.json({
        data: [
          { id: "grok-imagine-image", image_price: 2 },
          { id: "grok-4.7", prompt_text_token_price: 125, completion_text_token_price: 250 },
        ],
      });
    }
    return new Response("no", { status: 404 });
  };

  const muapi = await connectProviderModel({
    providerId: "muapi",
    name: "MuAPI",
    baseUrl: "https://api.muapi.ai",
    authScheme: "x-api-key",
    modality: "chat",
    secret: "sandbox-key-value",
    fetchImpl,
  });
  expect(muapi.ok).toBe(true);
  if (muapi.ok) {
    expect(muapi.endpoint).toBe("/api/v1/generate");
    expect(muapi.keyMode).toBe("sandbox");
    expect(muapi.message).toBe("MuAPI accepted the sandbox key.");
    expect(muapi.message).not.toContain("sandbox-key-value");
  }

  const grok = await connectProviderModel({
    providerId: "grok",
    name: "xAI Grok",
    baseUrl: "https://api.x.ai/v1",
    authScheme: "bearer",
    modality: "chat",
    secret: "xai-secret-value",
    fetchImpl,
  });
  expect(grok.ok).toBe(true);
  if (grok.ok) {
    expect(grok.endpoint).toBe("https://api.x.ai/v1/responses");
    expect(grok.inputTemplate.model).toBe("grok-4.7");
    expect(grok.message).not.toContain("xai-secret-value");
  }
});

test("a rejected key is a sentence and a Grok key cannot select lip-sync", async () => {
  const fetchImpl = async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("muapi")) return new Response("secret-body", { status: 401 });
    return Response.json({ data: [{ id: "grok-4.7", prompt_text_token_price: 1 }] });
  };

  const rejected = await connectProviderModel({
    providerId: "muapi",
    name: "MuAPI",
    baseUrl: "https://api.muapi.ai",
    authScheme: "x-api-key",
    modality: "chat",
    secret: "bad-secret-value",
    fetchImpl,
  });
  expect(rejected).toEqual({ ok: false, message: "MuAPI rejected the key." });

  const lipsync = await connectProviderModel({
    providerId: "grok",
    name: "xAI Grok",
    baseUrl: "https://api.x.ai/v1",
    authScheme: "bearer",
    modality: "lipsync",
    secret: "xai-secret-value",
    fetchImpl,
  });
  expect(lipsync).toEqual({ ok: false, message: "xAI Grok has no lip-sync model." });
});
