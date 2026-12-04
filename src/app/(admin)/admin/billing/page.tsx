import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import { paystackStatus, paystackStatusLabel } from "../../../../lib/billing/paystack-status";
import { BillingStoreError, readBillingSettings, type BillingSettings } from "../../../../lib/billing/store";
import { BillingPriceForm } from "./price-form";

export default function BillingPage() {
  return (
    <Suspense fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading billing…</p>}>
      <BillingConsole />
    </Suspense>
  );
}

export async function BillingConsole() {
  let redirectTo: "/sign-in" | "/projects" | null = null;

  try {
    await requirePlatformAdmin();
  } catch (error) {
    if (error instanceof ApiError && error.code === "unauthenticated") {
      redirectTo = "/sign-in";
    } else if (error instanceof ApiError && error.code === "forbidden") {
      redirectTo = "/projects";
    } else {
      throw error;
    }
  }

  if (redirectTo === "/sign-in") redirect("/sign-in");
  if (redirectTo === "/projects") redirect("/projects");

  const status = paystackStatus({
    secretKey: process.env.PAYSTACK_SECRET_KEY,
    mode: process.env.PAYSTACK_MODE,
  });

  let loadError: string | null = null;
  let price: BillingSettings | null = null;
  try {
    price = await readBillingSettings();
  } catch (error) {
    loadError =
      error instanceof BillingStoreError && error.code === "not_platform_admin"
        ? "You are not a super admin."
        : "The monthly price could not be loaded.";
  }

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <section className="flex flex-col gap-2 rounded-card bg-raised p-6 shadow-card">
        <h1 className="text-sm font-medium text-text">Billing</h1>
        <p className="text-sm text-text">{paystackStatusLabel(status)}</p>
        <p className="text-sm text-text-muted">
          Set one monthly amount and one currency. Credit packs are not listed and cannot be bought. This
          page does not start a Paystack charge. Open an organization from Accounts to grant a monthly or
          annual plan. Old ledger rows stay.
        </p>
        <Link
          href="/admin/accounts"
          className="self-start text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Accounts
        </Link>
      </section>

      {loadError ? (
        <p role="alert" className="text-sm text-text">
          {loadError}
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Monthly price</h2>
            <BillingPriceForm
              monthlyAmountMinor={price?.monthlyAmountMinor ?? null}
              currency={price?.currency ?? null}
            />
          </section>
        </>
      )}
    </main>
  );
}
