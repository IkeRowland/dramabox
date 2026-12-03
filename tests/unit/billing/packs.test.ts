import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { liveChargeNotAboveCost, parseAmount } from "../../../src/lib/billing/margin";
import { paystackStatus, paystackStatusLabel } from "../../../src/lib/billing/paystack-status";

const migration = readFileSync(
  "supabase/migrations/20261203120000_credit_packs_and_adjustments.sql",
  "utf8",
);
const page = readFileSync("src/app/(admin)/admin/billing/page.tsx", "utf8");
const actions = readFileSync("src/app/(admin)/admin/billing/actions.ts", "utf8");
const dossier = readFileSync(
  "src/app/(admin)/admin/accounts/organizations/[organizationId]/page.tsx",
  "utf8",
);

test("paystack status comes from the secret and the server mode flag", () => {
  expect(paystackStatus({ secretKey: "", mode: "live" })).toBe("not configured");
  expect(paystackStatus({ secretKey: "   ", mode: "live" })).toBe("not configured");
  expect(paystackStatus({ secretKey: null, mode: "test" })).toBe("not configured");
  expect(paystackStatus({ secretKey: "present", mode: "live" })).toBe("live");
  expect(paystackStatus({ secretKey: "present", mode: " LIVE " })).toBe("live");
  expect(paystackStatus({ secretKey: "present", mode: "test" })).toBe("test");
  expect(paystackStatus({ secretKey: "present", mode: "" })).toBe("test");
  expect(paystackStatus({ secretKey: "present" })).toBe("test");

  const status = paystackStatus({ secretKey: "present", mode: "live" });
  expect(status).not.toContain("present");
  expect(paystackStatusLabel(status)).toBe("Paystack is live.");
  expect(paystackStatusLabel("not configured")).toBe("Paystack is not configured.");
  expect(paystackStatusLabel("test")).toBe("Paystack is in test mode.");
});

test("a live charge that is not above provider cost is flagged", () => {
  expect(
    liveChargeNotAboveCost({ balanceKind: "live", creditCharge: 1, amountUsd: 1 }),
  ).toBe(true);
  expect(
    liveChargeNotAboveCost({ balanceKind: "live", creditCharge: 0.5, amountUsd: 1 }),
  ).toBe(true);
  expect(
    liveChargeNotAboveCost({ balanceKind: "live", creditCharge: 1.5, amountUsd: 1 }),
  ).toBe(false);
  expect(
    liveChargeNotAboveCost({ balanceKind: "live", creditCharge: 1, amountUsd: null }),
  ).toBe(false);
  expect(
    liveChargeNotAboveCost({ balanceKind: "sandbox", creditCharge: 1, amountUsd: 1 }),
  ).toBe(false);
  expect(parseAmount(null)).toBeNull();
  expect(parseAmount("1.25")).toBe(1.25);
});

test("packs and adjustments do not add a balance column or a Paystack charge", () => {
  expect(migration).toContain("create table public.credit_packs");
  expect(migration).toContain("paystack_amount_subunit integer not null");
  expect(migration).toContain("currency text not null");
  expect(migration).toContain("credits numeric(12, 4) not null");
  expect(migration).toContain("active boolean not null default true");
  expect(migration).toContain("retired_at timestamptz");
  expect(migration).toContain("active = false");
  expect(migration).toContain("create unique index ledger_operator_reference_once");
  expect(migration).toContain("post_credit_adjustment(");
  expect(migration).toContain("organization_id uuid");
  expect(migration).toContain("operator_reference text");
  expect(migration).toContain("requested_kind not in ('grant', 'void')");
  expect(migration).toContain("blank_reason");
  expect(migration).toContain("is_platform_admin");
  expect(migration).toContain("credit_pack.save");
  expect(migration).toContain("credit_pack.retire");
  expect(migration).toContain("credit.adjust");
  expect(migration).toContain("list_active_credit_packs");
  expect(migration).toContain("active = true and retired_at is null");
  expect(migration).not.toMatch(/add column\s+balance\b/i);
  expect(migration).not.toMatch(/delete from\s+(public\.)?credit_packs/i);
  expect(migration).not.toMatch(/delete from\s+(public\.)?ledger_entries/i);
  expect(migration).not.toContain("paystack_event");
  expect(migration).not.toContain("'purchase'");
  expect(migration).not.toContain("api.paystack.co");

  expect(page).toContain("paystackStatus");
  expect(page).toContain("PAYSTACK_SECRET_KEY");
  expect(page).toContain("PAYSTACK_MODE");
  expect(page).toContain("paystackStatusLabel(status)");
  expect(page).not.toContain("{process.env.PAYSTACK_SECRET_KEY}");
  expect(page).not.toContain("{process.env.PAYSTACK_MODE}");
  expect(page).not.toContain("api.paystack.co");
  expect(page).not.toContain("sk_live");
  expect(page).not.toContain("sk_test");
  expect(actions).not.toContain("fetch(");
  expect(actions).not.toContain("api.paystack.co");
  expect(actions).not.toContain("live_enabled");
  expect(dossier).toContain("AdjustForm");
  expect(dossier).toContain("Live charge is not above the provider cost.");
  expect(dossier).toContain("Purchases are the rows whose kind is purchase.");
  expect(dossier).not.toContain("live_enabled");
  expect(dossier).not.toContain("api.paystack.co");
});
