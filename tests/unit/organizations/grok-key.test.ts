import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { decryptSecret, encryptSecret } from "../../../src/lib/providers/credentials";
import {
  rejectedGrokKeyMessage,
  resolveJobCredential,
  storeCheckedOrganizationGrokKey,
  uncheckedGrokKeyMessage,
  XAI_MODELS_URL,
} from "../../../src/lib/organizations/grok-key";

const credentialKey = Buffer.from("0123456789abcdef0123456789abcdef");
const organizationSecret = "org-grok-secret-aaaa";
const platformMuapiSecret = "platform-muapi-key-bbbb";

const state = {
  organization: null as null | { secret_ciphertext: string },
  queried: [] as string[],
};

vi.mock("../../../src/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from(table: string) {
      state.queried.push(table);
      const api = {
        select() {
          return api;
        },
        eq() {
          return api;
        },
        maybeSingle: async () => {
          if (table === "organization_grok_keys") {
            return { data: state.organization, error: null };
          }
          return {
            data: { secret_ciphertext: encryptSecret(platformMuapiSecret, credentialKey) },
            error: null,
          };
        },
      };
      return api;
    },
  }),
}));

vi.mock("../../../src/lib/supabase/server", () => ({
  createClient: async () => {
    throw new Error("unused");
  },
}));

const originalKey = process.env.PROVIDER_CREDENTIAL_KEY;

afterEach(() => {
  state.organization = null;
  state.queried = [];
  if (originalKey === undefined) delete process.env.PROVIDER_CREDENTIAL_KEY;
  else process.env.PROVIDER_CREDENTIAL_KEY = originalKey;
});

function fakeFetch(status: number, body = ""): typeof fetch {
  return (async () => new Response(body, { status })) as typeof fetch;
}

test("a rejected key is not stored and a checked key is encrypted", async () => {
  const replaced: string[] = [];
  const replace = async (ciphertext: string, suffix: string) => {
    replaced.push(ciphertext, suffix);
  };

  const rejected = await storeCheckedOrganizationGrokKey({
    secret: organizationSecret,
    replace,
    fetchImpl: fakeFetch(401, "do-not-log-this-body"),
    credentialKey,
  });
  expect(rejected).toEqual({ ok: false, message: rejectedGrokKeyMessage });
  expect(replaced).toEqual([]);

  const forbidden = await storeCheckedOrganizationGrokKey({
    secret: organizationSecret,
    replace,
    fetchImpl: fakeFetch(403),
    credentialKey,
  });
  expect(forbidden).toEqual({ ok: false, message: rejectedGrokKeyMessage });

  const unchecked = await storeCheckedOrganizationGrokKey({
    secret: organizationSecret,
    replace,
    fetchImpl: fakeFetch(500),
    credentialKey,
  });
  expect(unchecked).toEqual({ ok: false, message: uncheckedGrokKeyMessage });

  const offline = await storeCheckedOrganizationGrokKey({
    secret: organizationSecret,
    replace,
    fetchImpl: (async () => {
      throw new Error("offline");
    }) as typeof fetch,
    credentialKey,
  });
  expect(offline).toEqual({ ok: false, message: uncheckedGrokKeyMessage });
  expect(replaced).toEqual([]);

  let requestedUrl = "";
  let authorization = "";
  const stored = await storeCheckedOrganizationGrokKey({
    secret: organizationSecret,
    replace,
    credentialKey,
    fetchImpl: (async (url, init) => {
      requestedUrl = String(url);
      const headers = new Headers(init?.headers);
      authorization = headers.get("Authorization") ?? "";
      return new Response("do-not-log-this-body", { status: 200 });
    }) as typeof fetch,
  });

  expect(stored).toEqual({ ok: true });
  expect(requestedUrl).toBe(XAI_MODELS_URL);
  expect(authorization).toBe(`Bearer ${organizationSecret}`);
  expect(replaced[1]).toBe("aaaa");
  expect(replaced[0]).not.toBe(organizationSecret);
  expect(decryptSecret(replaced[0] ?? "", credentialKey)).toBe(organizationSecret);
});

test("the job credential resolver returns the organization key and ignores a platform MuAPI credential", async () => {
  process.env.PROVIDER_CREDENTIAL_KEY = credentialKey.toString("base64");
  state.organization = {
    secret_ciphertext: encryptSecret(organizationSecret, credentialKey),
  };

  const result = await resolveJobCredential("00000000-0000-4000-8000-000000000001");

  expect(result).toEqual({ ok: true, secret: organizationSecret, vendor: "xai" });
  expect(result).not.toMatchObject({ secret: platformMuapiSecret });
  expect(state.queried).toEqual(["organization_grok_keys"]);

  state.organization = null;
  state.queried = [];
  const missing = await resolveJobCredential("00000000-0000-4000-8000-000000000001");
  expect(missing).toEqual({ ok: false, reason: "missing" });
  expect(state.queried).toEqual(["organization_grok_keys"]);

  const source = readFileSync("src/lib/organizations/grok-key.ts", "utf8");
  expect(source).not.toContain("provider_credentials");
  expect(source).not.toContain("resolveProviderCredential");
});

test("the settings source does not contain api_key or x-api-key", () => {
  const files = [
    "src/app/(studio)/(chrome)/settings/page.tsx",
    "src/app/(studio)/(chrome)/settings/grok-key-form.tsx",
    "src/app/(studio)/(chrome)/settings/grok-key-actions.ts",
  ];
  const source = files.map((file) => readFileSync(file, "utf8")).join("\n");
  expect(source).not.toContain("api_key");
  expect(source).not.toContain("x-api-key");
  expect(source).toContain("Grok key");
  expect(source).toContain('type="password"');
  expect(source).toContain('"Save"');
  expect(source).toContain('"Remove API Key"');
  expect(readFileSync(files[0], "utf8")).not.toContain("secret_ciphertext");
  expect(readFileSync(files[1], "utf8")).not.toContain("secret_ciphertext");

  const sql = readFileSync("supabase/migrations/20261204220000_organization_grok_keys.sql", "utf8");
  const grantEnd = sql.indexOf(") on table public.organization_grok_keys to authenticated");
  const grant = sql.slice(sql.indexOf("grant select ("), grantEnd);
  expect(grant).toContain("secret_suffix");
  expect(grant).toContain("updated_at");
  expect(grant).not.toContain("secret_ciphertext");
  expect(sql).toContain("'organization_grok_key.replace'");
  expect(sql).toContain("'organization_grok_key.remove'");
  expect(sql).toContain("'Replaced the organization Grok key'");
  expect(sql).toContain("'Removed the organization Grok key'");
  expect(sql).toContain("security definer");
  expect(sql).toContain("not_owner");
});
