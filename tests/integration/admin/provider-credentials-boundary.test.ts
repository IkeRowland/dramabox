import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";

const requiredEnv = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "STORY_ORG_MEMBER_EMAIL", "STORY_ORG_MEMBER_PASSWORD"] as const;

type RequiredEnv = (typeof requiredEnv)[number];

function readLocalEnvFile(): Record<string, string> {
  const path = resolve(process.cwd(), ".env.local");
  if (!existsSync(path)) return {};

  const values: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function loadRequiredEnv(): { values: Record<RequiredEnv, string>; missing: RequiredEnv[] } {
  const file = readLocalEnvFile();
  const values = {} as Record<RequiredEnv, string>;
  const missing: RequiredEnv[] = [];

  for (const name of requiredEnv) {
    const value = process.env[name] || file[name];
    if (!value) {
      missing.push(name);
      continue;
    }
    values[name] = value;
  }

  return { values, missing };
}

const { values: env, missing } = loadRequiredEnv();

if (missing.length > 0) {
  console.log(
    `provider credential boundary test skipped; missing hosted credentials: ${missing.join(", ")}`,
  );
}

test.skipIf(missing.length > 0)(
  "a member cannot read or write provider credentials",
  async () => {
    const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signedIn = await client.auth.signInWithPassword({
      email: env.STORY_ORG_MEMBER_EMAIL,
      password: env.STORY_ORG_MEMBER_PASSWORD,
    });
    expect(signedIn.error).toBeNull();

    const providers = await client.from("providers").select("id, name, base_url");
    expect(providers.error).toBeTruthy();
    expect(providers.error?.message.toLowerCase()).toMatch(/permission denied|row-level security/);

    const credentials = await client
      .from("provider_credentials")
      .select("provider_id, secret_suffix");
    expect(credentials.error).toBeTruthy();
    expect(credentials.error?.message.toLowerCase()).toMatch(/permission denied|row-level security/);

    const replaced = await client.rpc("replace_provider_credential", {
      actor_user_id: signedIn.data.user?.id,
      provider_id: "muapi",
      base_url: "https://api.muapi.ai",
      auth_scheme: "x-api-key",
      secret_ciphertext: "not-a-secret",
      secret_suffix: "cret",
      key_mode: "sandbox",
    });
    expect(replaced.error).toBeTruthy();
    expect(replaced.error?.message.toLowerCase()).toMatch(/permission denied/);
  },
  30_000,
);
