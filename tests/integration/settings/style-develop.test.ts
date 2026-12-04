import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { expect, test } from "vitest";

const requiredEnv = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "STORY_ORG_OWNER_EMAIL",
  "STORY_ORG_OWNER_PASSWORD",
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
  console.log(`style develop test skipped; missing env: ${missing.join(", ")}`);
}

async function signIn(email: string, password: string): Promise<SupabaseClient> {
  const client = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(error?.message ?? "Sign-in failed");
  return client;
}

test.skipIf(missing.length > 0)(
  "a new preset keeps an empty prompt until it is developed",
  async () => {
    const owner = await signIn(env.STORY_ORG_OWNER_EMAIL, env.STORY_ORG_OWNER_PASSWORD);
    const member = await signIn(env.STORY_ORG_MEMBER_EMAIL, env.STORY_ORG_MEMBER_PASSWORD);
    const suffix = crypto.randomUUID();
    const styleName = `Cold night ${suffix}`;
    let styleId = "";

    try {
      const before = await owner.from("projects").select("id", { count: "exact", head: true });
      expect(before.error).toBeNull();

      const added = await owner.rpc("add_visual_style", {
        name: styleName,
        brief: "A cold blue night.",
      });
      expect(added.error).toBeNull();
      expect(typeof added.data).toBe("string");
      styleId = added.data as string;

      const stored = await owner
        .from("visual_styles")
        .select("brief, look_line, description, prompt_fragment, rules")
        .eq("id", styleId)
        .maybeSingle();
      expect(stored.error).toBeNull();
      const row = stored.data as {
        brief: string;
        look_line: string;
        description: string;
        prompt_fragment: string;
        rules: Record<string, string>;
      };
      expect(row.brief).toBe("A cold blue night.");
      expect(row.look_line).toBe("");
      expect(row.description).toBe("");
      expect(row.prompt_fragment).toBe("");
      expect(row.rules).toEqual({});

      const refused = await member.rpc("create_project", {
        name: `Not ready ${suffix}`,
        aspect_ratio: "16:9",
        visual_style_id: styleId,
      });
      expect(refused.data).toBeNull();
      expect(refused.error?.message ?? "").toContain("style_not_ready");

      const after = await owner.from("projects").select("id", { count: "exact", head: true });
      expect(after.error).toBeNull();
      expect(after.count).toBe(before.count);

      const reference = await owner.rpc("add_visual_style_reference", {
        style_id: styleId,
        kind: "url",
        role: "light",
        take_note: "the lamp",
        leave_note: "the title",
        rights_confirmed: true,
        source_url: "https://example.com/look",
        storage_path: null,
      });
      expect(reference.error).toBeNull();
      const referenceId = reference.data as string;

      const hidden = await member
        .from("visual_style_references")
        .select("storage_path")
        .eq("id", referenceId);
      expect(hidden.error).not.toBeNull();

      const visible = await member
        .from("visual_style_references")
        .select("take_note, leave_note, rights_confirmed, source_url, origin")
        .eq("id", referenceId)
        .maybeSingle();
      expect(visible.error).toBeNull();
      const shown = visible.data as {
        take_note: string;
        source_url: string;
        rights_confirmed: boolean;
        origin: string;
      };
      expect(shown.take_note).toBe("the lamp");
      expect(shown.source_url).toBe("https://example.com/look");
      expect(shown.rights_confirmed).toBe(true);
      expect(shown.origin).toBe("owner");
      expect(shown).not.toHaveProperty("storage_path");
    } finally {
      if (styleId !== "") {
        const retired = await owner.rpc("retire_visual_style", { style_id: styleId });
        if (retired.error) throw new Error(retired.error.message);
      }
    }
  },
  60_000,
);
