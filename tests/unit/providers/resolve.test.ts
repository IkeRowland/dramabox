import { afterEach, expect, test, vi } from "vitest";
import { encryptSecret } from "../../../src/lib/providers/credentials";
import { resolveProviderCredential } from "../../../src/lib/providers/store";

const state = {
  provider: {
    id: "muapi",
    name: "MuAPI",
    base_url: "https://api.muapi.ai",
    auth_scheme: "x-api-key",
    kind: "built_in",
  },
  credential: null as null | { secret_ciphertext: string; key_mode: string | null },
};

vi.mock("../../../src/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(table: string) {
      const api = {
        select() {
          return api;
        },
        eq() {
          return api;
        },
        maybeSingle: async () => {
          if (table === "providers") return { data: state.provider, error: null };
          return { data: state.credential, error: null };
        },
      };
      return api;
    },
  }),
}));

const originalKey = process.env.PROVIDER_CREDENTIAL_KEY;
const originalMuapi = process.env.MUAPI_API_KEY;

afterEach(() => {
  state.credential = null;
  if (originalKey === undefined) delete process.env.PROVIDER_CREDENTIAL_KEY;
  else process.env.PROVIDER_CREDENTIAL_KEY = originalKey;
  if (originalMuapi === undefined) delete process.env.MUAPI_API_KEY;
  else process.env.MUAPI_API_KEY = originalMuapi;
});

test("resolve refuses a production MuAPI key during sandbox spend without decrypting it", async () => {
  state.credential = { secret_ciphertext: "not-encrypted", key_mode: "production" };
  process.env.MUAPI_API_KEY = "env-key-should-not-be-selected";

  const result = await resolveProviderCredential({ providerId: "muapi", spend: "sandbox" });

  expect(result).toEqual({ ok: false, reason: "production_key_blocked" });
});

test("resolve uses MUAPI_API_KEY when no credential is stored", async () => {
  state.credential = null;
  process.env.MUAPI_API_KEY = "env-sandbox-key";

  const result = await resolveProviderCredential({ providerId: "muapi", spend: "sandbox" });

  expect(result).toMatchObject({
    ok: true,
    source: "env",
    secret: "env-sandbox-key",
    providerId: "muapi",
  });
});

test("resolve decrypts a stored sandbox key for sandbox spend", async () => {
  const key = Buffer.from("0123456789abcdef0123456789abcdef");
  process.env.PROVIDER_CREDENTIAL_KEY = key.toString("base64");
  state.credential = {
    secret_ciphertext: encryptSecret("stored-sandbox-key", key),
    key_mode: "sandbox",
  };

  const result = await resolveProviderCredential({ providerId: "muapi", spend: "sandbox" });

  expect(result).toMatchObject({
    ok: true,
    source: "stored",
    secret: "stored-sandbox-key",
    keyMode: "sandbox",
  });
});
