import { randomBytes } from "node:crypto";
import { afterEach, expect, test, vi } from "vitest";
import {
  CREDENTIAL_KEY_ENV,
  MUAPI_ENV,
  authHeaders,
  builtinEnvName,
  customProviderId,
  decryptSecret,
  encryptSecret,
  loadCredentialKey,
  maskedSuffix,
  normalizeBaseUrl,
  probeProvider,
  probeUrl,
  selectCredential,
} from "../../../src/lib/providers/credentials";

const originalKey = process.env[CREDENTIAL_KEY_ENV];
const originalMuapi = process.env[MUAPI_ENV];

afterEach(() => {
  if (originalKey === undefined) delete process.env[CREDENTIAL_KEY_ENV];
  else process.env[CREDENTIAL_KEY_ENV] = originalKey;
  if (originalMuapi === undefined) delete process.env[MUAPI_ENV];
  else process.env[MUAPI_ENV] = originalMuapi;
  vi.restoreAllMocks();
});

test("a secret round-trips and the ciphertext does not contain it", () => {
  const key = randomBytes(32);
  const secret = "sandbox-key-value-should-stay-hidden";
  const stored = encryptSecret(secret, key);
  expect(stored.startsWith("v1.")).toBe(true);
  expect(stored).not.toContain(secret);
  expect(decryptSecret(stored, key)).toBe(secret);
  expect(() => decryptSecret(stored, randomBytes(32))).toThrow();
});

test("the encryption key accepts 32 encoded bytes and rejects a short value", () => {
  const encoded = randomBytes(32).toString("base64");
  expect(loadCredentialKey(encoded)?.length).toBe(32);
  expect(loadCredentialKey(randomBytes(32).toString("hex"))?.length).toBe(32);
  expect(loadCredentialKey("short")).toBeNull();
  expect(loadCredentialKey("")).toBeNull();
});

test("a production MuAPI key is not selected while spend is sandbox", () => {
  expect(
    selectCredential({
      providerId: "muapi",
      kind: "built_in",
      hasStoredSecret: true,
      keyMode: "production",
      spend: "sandbox",
      envConfigured: true,
    }),
  ).toEqual({ use: "blocked" });

  expect(
    selectCredential({
      providerId: "muapi",
      kind: "built_in",
      hasStoredSecret: true,
      keyMode: "sandbox",
      spend: "sandbox",
      envConfigured: true,
    }),
  ).toEqual({ use: "stored" });

  expect(
    selectCredential({
      providerId: "muapi",
      kind: "built_in",
      hasStoredSecret: true,
      keyMode: "production",
      spend: "live",
      envConfigured: false,
    }),
  ).toEqual({ use: "stored" });
});

test("a missing MuAPI credential falls back to the server env name", () => {
  expect(builtinEnvName("muapi")).toBe(MUAPI_ENV);
  expect(builtinEnvName("openai")).toBeNull();
  expect(
    selectCredential({
      providerId: "muapi",
      kind: "built_in",
      hasStoredSecret: false,
      keyMode: null,
      spend: "sandbox",
      envConfigured: true,
    }),
  ).toEqual({ use: "env", name: MUAPI_ENV });
  expect(
    selectCredential({
      providerId: "openai",
      kind: "built_in",
      hasStoredSecret: false,
      keyMode: null,
      spend: "sandbox",
      envConfigured: false,
    }),
  ).toEqual({ use: "missing" });
});

test("probes use a cheap authenticated GET and no model id", () => {
  expect(probeUrl("muapi", "https://api.muapi.ai", "built_in")).toBe(
    "https://api.muapi.ai/api/v1/key/info",
  );
  expect(probeUrl("openai", "https://example.com/v1", "built_in")).toBe(
    "https://example.com/v1/models",
  );
  expect(probeUrl("grok", "https://api.x.ai/v1", "built_in")).toBe("https://api.x.ai/v1/models");
  expect(probeUrl("gemini", "https://generativelanguage.googleapis.com", "built_in")).toBe(
    "https://generativelanguage.googleapis.com/v1beta/models",
  );
  expect(probeUrl("fal", "https://api.fal.ai/v1", "built_in")).toBe("https://api.fal.ai/v1/models");
  expect(probeUrl("custom-acme-ab12cd", "https://vendor.example/v1", "custom")).toBe(
    "https://vendor.example/v1",
  );

  const urls = ["muapi", "grok", "gemini", "openai", "fal"].map((id) =>
    probeUrl(id, "https://vendor.example", "built_in"),
  );
  expect(urls.join(" ")).not.toMatch(/gpt-|grok-|gemini-|fal-ai\/|claude-/);

  expect(authHeaders("muapi", "x-api-key", "secret-value")["x-api-key"]).toBe("secret-value");
  expect(authHeaders("openai", "bearer", "secret-value").Authorization).toBe("Bearer secret-value");
  expect(authHeaders("gemini", "x-api-key", "secret-value")["x-goog-api-key"]).toBe("secret-value");
  expect(authHeaders("fal", "x-api-key", "secret-value").Authorization).toBe("Key secret-value");
});

test("a connection probe returns a sentence and drops the vendor body", async () => {
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    void input;
    void init;
    return new Response("vendor-body-must-not-leak", { status: 401 });
  });
  const result = await probeProvider({
    providerId: "muapi",
    name: "MuAPI",
    kind: "built_in",
    baseUrl: "https://api.muapi.ai",
    authScheme: "x-api-key",
    secret: "super-secret-key",
    fetchImpl,
  });
  expect(result).toEqual({ ok: false, message: "MuAPI rejected the key." });
  expect(result.message).not.toContain("super-secret-key");
  expect(result.message).not.toContain("vendor-body");
  const call = fetchImpl.mock.calls[0];
  expect(call?.[0]).toBe("https://api.muapi.ai/api/v1/key/info");
  expect(JSON.stringify(call?.[1])).not.toContain("vendor-body");
});

test("base URLs stay https and a custom id keeps the submitted shape", () => {
  expect(normalizeBaseUrl("https://api.openai.com/v1")).toBe("https://api.openai.com/v1");
  expect(normalizeBaseUrl("http://api.openai.com/v1")).toBeNull();
  expect(normalizeBaseUrl("https://user:pass@api.openai.com/v1")).toBeNull();
  expect(normalizeBaseUrl("https://api.openai.com/v1?api_key=hidden")).toBeNull();
  const id = customProviderId("Northwind Video");
  expect(id).toMatch(/^custom-northwind-video-[a-f0-9]{6}$/);
  expect(maskedSuffix("ab12")).toBe("••••ab12");
  expect(maskedSuffix(null)).toBe("Not saved");
});
