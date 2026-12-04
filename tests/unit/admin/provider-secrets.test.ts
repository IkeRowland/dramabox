import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const action = readFileSync("src/app/(admin)/admin/providers/actions.ts", "utf8");
const settings = readFileSync("src/app/(studio)/(chrome)/settings/page.tsx", "utf8");
const page = readFileSync("src/app/(admin)/admin/providers/page.tsx", "utf8");
const migration = readFileSync(
  "supabase/migrations/20261202234500_provider_credentials.sql",
  "utf8",
);

test("the provider action and settings page do not return a ciphertext or a public provider key", () => {
  expect(action).not.toContain("secret_ciphertext");
  expect(action).not.toContain("ciphertext");
  expect(action).not.toContain("NEXT_PUBLIC_");
  expect(settings).not.toContain("secret_ciphertext");
  expect(settings).not.toContain("ciphertext");
  expect(settings).not.toContain("NEXT_PUBLIC_");
  expect(settings.toLowerCase()).not.toContain("provider key");
  expect(settings.toLowerCase()).not.toContain("base url");
  expect(settings.toLowerCase()).not.toContain("storage path");
  expect(settings).not.toMatch(/NEXT_PUBLIC_[A-Z0-9_]*(KEY|SECRET|TOKEN)/);
  expect(page).not.toContain("secret_ciphertext");
  expect(page).not.toContain("NEXT_PUBLIC_");
});

test("save and remove require a super admin, audit the provider, and revalidate", () => {
  expect(action).toContain("requirePlatformAdmin");
  expect(action).toContain('revalidatePath("/admin/providers")');
  expect(action).not.toContain('from("jobs")');
  expect(action).not.toContain("paystack");
  expect(action).not.toContain("huobao");
  expect(migration).toContain("'provider_credential.replace'");
  expect(migration).toContain("'provider_credential.remove'");
  expect(migration).toContain("'provider'");
  expect(migration).toContain("Replaced the provider credential");
  expect(migration).toContain("Removed the provider credential");
  expect(migration).not.toContain("NEXT_PUBLIC_");
  expect(migration).toContain("revoke all on table public.providers from public, anon, authenticated");
  expect(migration).toContain(
    "revoke all on table public.provider_credentials from public, anon, authenticated",
  );
  expect(migration).toContain("('muapi', 'MuAPI'");
  expect(migration).toContain("('grok', 'xAI Grok'");
  expect(migration).toContain("('gemini', 'Google Gemini'");
  expect(migration).toContain("('openai', 'OpenAI'");
  expect(migration).toContain("('fal', 'Fal'");
  expect(migration).toContain("provider_id <> 'muapi' or key_mode is not null");
});

test("fal is removed from the live provider list", () => {
  const removal = readFileSync("supabase/migrations/20261204200000_remove_fal_provider.sql", "utf8");
  const credentials = readFileSync("src/lib/providers/credentials.ts", "utf8");
  const page = readFileSync("src/app/(admin)/admin/providers/page.tsx", "utf8");
  expect(removal).toContain("delete from public.providers");
  expect(removal).toContain("'fal'");
  expect(credentials).not.toContain('"fal"');
  expect(page).not.toMatch(/\bFal\b/);
});
