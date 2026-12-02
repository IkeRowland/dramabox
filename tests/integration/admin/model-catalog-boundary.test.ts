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
  console.log(`model catalog boundary test skipped; missing hosted credentials: ${missing.join(", ")}`);
}

async function signIn(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(error?.message ?? "Sign-in failed");
  return client;
}

function denied(message: string | undefined): boolean {
  return /permission denied|row-level security/i.test(message ?? "");
}

test.skipIf(missing.length > 0)(
  "a member cannot insert or update the catalog or task routes",
  async () => {
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);

    const selected = await member.from("model_catalog").select("id");
    expect(selected.error).toBeNull();

    const routes = await member.from("task_routes").select("stage, tier, model_id");
    expect(routes.error).toBeNull();

    const inserted = await member.from("model_catalog").insert({
      id: "member-denied",
      modality: "chat",
      tier: "draft",
      endpoint: "/denied",
      input_template: {},
    });
    expect(inserted.error).toBeTruthy();
    expect(denied(inserted.error?.message)).toBe(true);

    const updated = await member.from("model_catalog").update({ display_name: "Denied" }).eq("id", "missing");
    expect(updated.error).toBeTruthy();
    expect(denied(updated.error?.message)).toBe(true);

    const removed = await member.from("model_catalog").delete().eq("id", "missing");
    expect(removed.error).toBeTruthy();
    expect(denied(removed.error?.message)).toBe(true);

    const routeInserted = await member.from("task_routes").insert({
      stage: "rewrite",
      tier: "draft",
      model_id: "missing",
    });
    expect(routeInserted.error).toBeTruthy();
    expect(denied(routeInserted.error?.message)).toBe(true);

    const routeUpdated = await member
      .from("task_routes")
      .update({ model_id: "missing" })
      .eq("stage", "rewrite")
      .eq("tier", "draft");
    expect(routeUpdated.error).toBeTruthy();
    expect(denied(routeUpdated.error?.message)).toBe(true);

    const saved = await member.rpc("save_model_catalog", {
      model_id: "",
      provider_id: "denied",
      display_name: "Denied",
      modality: "chat",
      tier: "draft",
      endpoint: "/denied",
      latest_amount_usd: null,
      credit_price: null,
      live_enabled: false,
      input_template: { prompt: "denied" },
    });
    expect(saved.error).toBeTruthy();
    expect(saved.error?.message).toContain("not_platform_admin");

    const retired = await member.rpc("retire_model_catalog", { model_id: "missing" });
    expect(retired.error).toBeTruthy();
    expect(retired.error?.message).toContain("not_platform_admin");

    const routed = await member.rpc("save_task_route", {
      stage: "rewrite",
      tier: "draft",
      model_id: null,
    });
    expect(routed.error).toBeTruthy();
    expect(routed.error?.message).toContain("not_platform_admin");

    const still = await member.from("model_catalog").select("id").eq("id", "member-denied");
    expect(still.error).toBeNull();
    expect(still.data).toEqual([]);
  },
  30_000,
);
