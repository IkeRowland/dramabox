import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { PrimaryButton } from "../../../components/ui/PrimaryButton";
import { TextField } from "../../../components/ui/TextField";
import { ApiError } from "../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../lib/auth/require-platform-admin";
import { firstQuery, operationsPeriod } from "../../../lib/operations/period";
import {
  listWebhookReceipts,
  OperationsStoreError,
  readOperationsHome,
  type OperationsHome,
  type WebhookReceipt,
} from "../../../lib/operations/store";
import { PauseLiveGenerationForm } from "./pause-form";

const jobStatusOrder = ["queued", "running", "succeeded", "failed", "blocked", "recoverable"] as const;

export default function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[]; to?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading the console…</p>}>
      <AdminHome searchParams={searchParams} />
    </Suspense>
  );
}

export async function AdminHome({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[]; to?: string | string[] }>;
}) {
  const query = await searchParams;
  let admin: { userId: string; email: string } | null = null;
  let redirectTo: "/sign-in" | "/projects" | null = null;

  try {
    admin = await requirePlatformAdmin();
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
  if (redirectTo === "/projects" || !admin) redirect("/projects");

  await connection();
  const period = operationsPeriod({
    from: firstQuery(query.from),
    to: firstQuery(query.to),
  });

  let loadError: string | null = null;
  let home: OperationsHome | null = null;
  let receipts: WebhookReceipt[] = [];
  try {
    home = await readOperationsHome(period.start, period.end);
    receipts = await listWebhookReceipts();
  } catch (error) {
    loadError =
      error instanceof OperationsStoreError && error.code === "invalid_period"
        ? "Choose a period that ends after it starts."
        : error instanceof OperationsStoreError && error.code === "not_platform_admin"
          ? "You are not a super admin."
          : "The console could not be loaded.";
  }

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
        <h1 className="text-sm font-medium text-text">Operations</h1>
        <p className="text-sm text-text">{admin.email}</p>
        <p className="text-sm text-text-muted">
          Counts and spend use this period. Outstanding credits are the current ledger sum.
        </p>
        <form method="get" action="/admin" className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <TextField id="period-from" name="from" label="From" type="date" defaultValue={period.from} />
          <TextField id="period-to" name="to" label="To" type="date" defaultValue={period.to} />
          <PrimaryButton type="submit">Show period</PrimaryButton>
        </form>
        <div className="flex flex-wrap gap-4">
          <Link
            href="/admin/jobs"
            className="text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Jobs
          </Link>
          <Link
            href="/admin/audit"
            className="text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Audit
          </Link>
          <Link
            href="/admin/accounts"
            className="text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Accounts
          </Link>
          <Link
            href="/admin/billing"
            className="text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Billing
          </Link>
          <Link
            href="/admin/models"
            className="text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Models
          </Link>
          <Link
            href="/admin/providers"
            className="text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Providers
          </Link>
        </div>
      </section>

      {loadError || !home ? (
        <p role="alert" className="text-sm text-text">
          {loadError ?? "The console could not be loaded."}
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Period totals</h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-text-muted">New users</dt>
                <dd className="text-text">{home.newUsers}</dd>
              </div>
              <div>
                <dt className="text-text-muted">New organizations</dt>
                <dd className="text-text">{home.newOrganizations}</dd>
              </div>
              <div>
                <dt className="text-text-muted">Sandbox credits outstanding</dt>
                <dd className="text-text">{home.sandboxCreditsOutstanding}</dd>
              </div>
              <div>
                <dt className="text-text-muted">Live credits outstanding</dt>
                <dd className="text-text">{home.liveCreditsOutstanding}</dd>
              </div>
              <div>
                <dt className="text-text-muted">Provider cost</dt>
                <dd className="text-text">{home.providerCost}</dd>
              </div>
              <div>
                <dt className="text-text-muted">Credit charges</dt>
                <dd className="text-text">{home.creditCharges}</dd>
              </div>
            </dl>
            <h3 className="text-sm font-medium text-text">Jobs by status</h3>
            <ul className="grid gap-2 text-sm sm:grid-cols-2">
              {jobStatusOrder.map((status) => (
                <li key={status} className="flex items-center justify-between gap-3 text-text">
                  <span className="text-text-muted">{status}</span>
                  <span>{home.jobsByStatus[status]}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Live generation</h2>
            <PauseLiveGenerationForm paused={home.liveGenerationPaused} />
          </section>

          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Webhook receipts</h2>
            {receipts.length === 0 ? (
              <p className="text-sm text-text-muted">No webhook receipts yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-text-muted">
                      <th className="py-1 pr-3 font-medium">Time</th>
                      <th className="py-1 pr-3 font-medium">Source</th>
                      <th className="py-1 pr-3 font-medium">Type</th>
                      <th className="py-1 pr-3 font-medium">Verification</th>
                    </tr>
                  </thead>
                  <tbody>
                    {receipts.map((receipt) => (
                      <tr key={receipt.id} className="align-top text-text">
                        <td className="py-1 pr-3">{receipt.receivedAt}</td>
                        <td className="py-1 pr-3">{receipt.source}</td>
                        <td className="py-1 pr-3">{receipt.eventType}</td>
                        <td className="py-1 pr-3">{receipt.verified ? "Passed" : "Failed"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
