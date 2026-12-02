import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const accountSources = files("src/app/(admin)/admin/accounts")
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");
const store = readFileSync("src/lib/accounts/store.ts", "utf8");
const copy = readFileSync("src/lib/accounts/copy.ts", "utf8");
const migration = readFileSync(
  "supabase/migrations/20261203010000_account_suspension_and_directory.sql",
  "utf8",
);
const membership = readFileSync(
  "supabase/migrations/20261130231100_create_organizations_and_memberships.sql",
  "utf8",
);

test("admin account pages do not impersonate or use the service role", () => {
  const source = `${accountSources}\n${store}`;
  expect(source).not.toContain("signInAsUser");
  expect(source).not.toContain("generateLink");
  expect(source).not.toContain("setSession");
  expect(source).not.toContain("createAdminClient");
  expect(source).not.toContain("SUPABASE_SERVICE_ROLE");
  expect(source).not.toContain("service_role");
  expect(accountSources).toContain('name="confirm"');
  expect(accountSources).toContain('value="yes"');
  expect(copy).toContain("sign-in");
  expect(copy).toContain("New jobs");
  expect(copy.toLowerCase()).toContain("checkout");
});

test("suspension is a platform flag and does not add a membership role", () => {
  expect(membership).toContain("check (role in ('owner', 'member'))");
  expect(migration).not.toMatch(/alter table\s+(public\.)?memberships/i);
  expect(migration).toContain("suspended_at");
  expect(migration).toContain("user_flags");
  expect(migration).toContain("organization_suspended");
  expect(migration).toContain("start_checkout");
  expect(migration).toContain("is_platform_admin");
  expect(migration).not.toContain("delete from auth.users");
  expect(migration).not.toContain("delete from public.organizations");
  expect(migration).not.toContain("delete from public.projects");
  expect(migration).not.toMatch(/update\s+public\.jobs/i);
  expect(migration).not.toContain("signInAsUser");
  expect(migration).not.toContain("generateLink");
});
