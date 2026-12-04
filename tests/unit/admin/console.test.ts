import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const migration = readFileSync(
  "supabase/migrations/20261202233000_platform_admins_and_audit_events.sql",
  "utf8",
);
const membership = readFileSync(
  "supabase/migrations/20261130231100_create_organizations_and_memberships.sql",
  "utf8",
);
const page = readFileSync("src/app/(admin)/admin/page.tsx", "utf8");
const layout = readFileSync("src/app/(admin)/admin/layout.tsx", "utf8");
const chrome = readFileSync("src/components/admin/AdminChrome.tsx", "utf8");
const header = readFileSync("src/components/studio/HeaderNav.tsx", "utf8");
const studioChrome = readFileSync("src/app/(studio)/(chrome)/layout.tsx", "utf8");
const guard = readFileSync("src/lib/auth/require-platform-admin.ts", "utf8");
const settings = readFileSync("src/app/(studio)/(chrome)/settings/page.tsx", "utf8");

test("the platform grant is not a membership role and the migration names no person", () => {
  expect(membership).toContain("check (role in ('owner', 'member'))");
  expect(migration).not.toMatch(/alter table\s+(public\.)?memberships/i);
  expect(migration).not.toContain("super_admin");
  expect(migration).not.toContain("NEXT_PUBLIC_");
  expect(migration).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  expect(migration).toContain("dramabox.platform_admin_allowlist");
  expect(migration).toContain("auth.jwt() ->> 'email'");
  expect(migration).toContain("claim_platform_admin");
  expect(migration).toContain("grant_platform_admin");
  expect(migration).toContain("revoke_platform_admin");
  expect(migration).toContain("last_platform_admin");
  expect(migration).not.toMatch(/secret|password|api_key|provider/i);
  expect(migration).toContain("audit_events");
  expect(migration).toContain("platform_admins");
});

test("the console is an admin frame and the studio link follows the grant", () => {
  expect(layout).toContain("GlobalHeader");
  expect(layout).toContain("showAdmin");
  expect(layout).toContain("AdminChrome");
  expect(layout).toContain('redirectTo = "/sign-in"');
  expect(layout).toContain('redirectTo = "/projects"');
  expect(layout).toContain("if (redirectTo) redirect(redirectTo);");
  expect(layout).not.toContain("SettingsChrome");
  expect(layout).not.toContain("SettingsCard");
  expect(chrome).toContain('aria-label="Admin"');
  expect(chrome).toContain(">Admin<");
  expect(chrome).toContain('href: "/admin/jobs"');
  expect(chrome).toContain('href: "/admin/billing"');
  expect(chrome).toContain('href: "/admin/providers"');
  expect(chrome).toContain("w-[220px]");
  expect(page).toContain("Operations");
  expect(page).toContain("admin.email");
  expect(page).toContain("New users");
  expect(page).toContain("New organizations");
  expect(page).toContain("Active monthly subscriptions");
  expect(page).toContain("Active annual subscriptions");
  expect(page).toContain("Fees collected");
  expect(page).toContain("Provider cost");
  expect(page).not.toContain("Sandbox credits outstanding");
  expect(page).not.toContain("Outstanding credits");
  expect(page).toContain("No webhook receipts yet.");
  expect(page).not.toContain("SettingsChrome");
  expect(page).not.toContain("SettingsCard");
  expect(page).not.toContain("provider key");
  expect(page).not.toContain("huobao");
  expect(header).toContain('href="/admin"');
  expect(header).toContain("showAdmin");
  expect(header).toContain("{showAdmin ? (");
  expect(studioChrome).toContain("hasPlatformAdminGrant");
  expect(studioChrome).toContain("showAdmin={showAdmin}");
  expect(guard).not.toContain('role === "owner"');
  expect(guard).toContain("is_platform_admin");
  expect(settings).not.toContain("provider key");
});
