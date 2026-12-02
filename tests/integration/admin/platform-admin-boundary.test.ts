import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";

const requiredEnv = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "STORY_ORG_MEMBER_EMAIL",
  "STORY_ORG_MEMBER_PASSWORD",
] as const;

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
    `platform admin boundary test skipped; missing hosted credentials: ${missing.join(", ")}`,
  );
}

async function signIn(email: string, password: string): Promise<{
  client: SupabaseClient;
  userId: string;
}> {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  const { data, error } = await client.auth.signInWithPassword({
    email,
    password,
  });
  if (error || !data.user) {
    throw new Error(error?.message ?? "Sign-in failed");
  }
  return { client, userId: data.user.id };
}

test.skipIf(missing.length > 0)(
  "a member without the grant cannot select audit events or insert a platform admin",
  async () => {
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);

    const grant = await member.client.rpc("is_platform_admin");
    expect(grant.error).toBeNull();
    expect(grant.data).toBe(false);

    const inserted = await member.client.from("platform_admins").insert({
      user_id: member.userId,
      created_by: member.userId,
    });
    expect(inserted.error).toBeTruthy();
    expect(inserted.error?.message.toLowerCase()).toMatch(/permission denied|row-level security/);

    const selected = await member.client.from("audit_events").select("id, action, summary");
    expect(selected.error).toBeNull();
    expect(selected.data).toEqual([]);

    const granted = await member.client.rpc("grant_platform_admin", {
      target_user_id: member.userId,
    });
    expect(granted.error).toBeTruthy();
    expect(granted.error?.message).toContain("not_platform_admin");

    const revoked = await member.client.rpc("revoke_platform_admin", {
      target_user_id: member.userId,
    });
    expect(revoked.error).toBeTruthy();
    expect(revoked.error?.message).toContain("not_platform_admin");

    const still = await member.client.rpc("is_platform_admin");
    expect(still.error).toBeNull();
    expect(still.data).toBe(false);
  },
  30_000,
);
