import { randomUUID } from "node:crypto";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { accessActionCopy } from "../../../../../../lib/accounts/copy";
import {
  AccountStoreError,
  readOrganizationAccount,
} from "../../../../../../lib/accounts/store";
import { ApiError } from "../../../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../../../lib/auth/require-platform-admin";
import { liveChargeNotAboveCost, parseAmount } from "../../../../../../lib/billing/margin";
import {
  BillingStoreError,
  readOrganizationBilling,
  type BillingJob,
  type LedgerRow,
  type OrganizationBilling,
} from "../../../../../../lib/billing/store";
import { readOrganizationGrokKeyStatus } from "../../../../../../lib/organizations/grok-key";
import { maskedSuffix } from "../../../../../../lib/providers/credentials";
import { AdjustForm } from "../../../billing/adjust-form";
import { ConfirmAccessAction } from "../../confirm-action";

export default function OrganizationAccountPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  return (
    <Suspense
      fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading the organization…</p>}
    >
      <OrganizationAccountRecord params={params} />
    </Suspense>
  );
}

export async function OrganizationAccountRecord({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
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

  if (!z.uuid().safeParse(organizationId).success) {
    return (
      <main className="mx-auto flex w-full max-w-[880px] flex-col gap-3 px-6 py-8">
        <p className="text-sm text-text">That organization could not be found.</p>
      </main>
    );
  }

  let loadError: string | null = null;
  let account: Awaited<ReturnType<typeof readOrganizationAccount>> | null = null;
  try {
    account = await readOrganizationAccount(organizationId);
  } catch (error) {
    loadError =
      error instanceof AccountStoreError && error.code === "no_organization"
        ? "That organization could not be found."
        : error instanceof AccountStoreError && error.code === "not_platform_admin"
          ? "You are not a super admin."
          : "That organization could not be loaded.";
  }

  const suspended = account?.suspendedAt != null;
  let billing: OrganizationBilling | null = null;
  let billingError: string | null = null;
  if (account) {
    try {
      billing = await readOrganizationBilling(account.organizationId);
    } catch (error) {
      billingError =
        error instanceof BillingStoreError && error.code === "not_platform_admin"
          ? "You are not a super admin."
          : "The ledger could not be loaded.";
    }
  }
  const operatorReference = account ? randomUUID() : "";
  const grokStatus = account ? await readOrganizationGrokKeyStatus(account.organizationId) : null;

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <Link
        href="/admin/accounts"
        className="self-start text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        Accounts
      </Link>
      {loadError || !account ? (
        <p role="alert" className="text-sm text-text">
          {loadError ?? "That organization could not be loaded."}
        </p>
      ) : (
        <section className="flex flex-col gap-4 rounded-card bg-raised p-6 shadow-card">
          <h1 className="text-sm font-medium text-text">{account.name}</h1>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-text-muted">Organization</dt>
              <dd className="text-text">{suspended ? "Suspended" : "Active"}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Projects</dt>
              <dd className="text-text">{account.projectCount}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Sandbox balance</dt>
              <dd className="text-text">{account.sandboxBalance}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Live balance</dt>
              <dd className="text-text">{account.liveBalance}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Concurrency cap</dt>
              <dd className="text-text">{account.concurrencyCap}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Grok key</dt>
              <dd className="text-text">
                {grokStatus?.ok ? maskedSuffix(grokStatus.suffix) : "The Grok key could not be loaded."}
              </dd>
            </div>
          </dl>
          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-medium text-text">Owner</h2>
            {account.owners.length === 0 ? (
              <p className="text-sm text-text-muted">This organization has no owner.</p>
            ) : (
              <ul className="flex flex-col gap-1 text-sm">
                {account.owners.map((owner) => (
                  <li key={owner.userId}>
                    <Link
                      href={`/admin/accounts/users/${owner.userId}`}
                      className="font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {owner.email === "" ? "No email" : owner.email}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-medium text-text">Members</h2>
            {account.members.length === 0 ? (
              <p className="text-sm text-text-muted">This organization has no members.</p>
            ) : (
              <ul className="flex flex-col gap-4">
                {account.members.map((member) => {
                  const nextRole = member.role === "owner" ? "member" : "owner";
                  return (
                    <li key={member.userId} className="flex flex-col gap-2 text-sm">
                      <p className="text-text">
                        <Link
                          href={`/admin/accounts/users/${member.userId}`}
                          className="font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          {member.email === "" ? "No email" : member.email}
                        </Link>
                        <span className="text-text-muted"> · {member.role}</span>
                      </p>
                      <ConfirmAccessAction
                        intent="set-role"
                        label={nextRole === "owner" ? "Change to owner" : "Change to member"}
                        copy={
                          nextRole === "owner"
                            ? accessActionCopy.makeOwner
                            : accessActionCopy.makeMember
                        }
                        userId={member.userId}
                        organizationId={account.organizationId}
                        role={nextRole}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          {billingError ? (
            <p role="alert" className="text-sm text-text">
              {billingError}
            </p>
          ) : billing ? (
            <OrganizationBillingRecord
              billing={billing}
              organizationId={account.organizationId}
              operatorReference={operatorReference}
            />
          ) : null}
          {suspended ? (
            <ConfirmAccessAction
              intent="restore-organization"
              label="Restore organization"
              copy={accessActionCopy.restoreOrganization}
              organizationId={account.organizationId}
            />
          ) : (
            <ConfirmAccessAction
              intent="suspend-organization"
              label="Suspend organization"
              copy={accessActionCopy.suspendOrganization}
              organizationId={account.organizationId}
            />
          )}
        </section>
      )}
    </main>
  );
}

function OrganizationBillingRecord({
  billing,
  organizationId,
  operatorReference,
}: {
  billing: OrganizationBilling;
  organizationId: string;
  operatorReference: string;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-text">Ledger</h2>
        <p className="text-sm text-text-muted">
          Purchases are the rows whose kind is purchase. The balance above is the ledger sum.
        </p>
        {billing.ledger.length === 0 ? (
          <p className="text-sm text-text-muted">No ledger rows yet.</p>
        ) : (
          <LedgerTable rows={billing.ledger} />
        )}
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-text">Jobs</h2>
        {billing.jobs.length === 0 ? (
          <p className="text-sm text-text-muted">No jobs yet.</p>
        ) : (
          <JobTable jobs={billing.jobs} />
        )}
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-text">Grant or void</h2>
        <AdjustForm organizationId={organizationId} operatorReference={operatorReference} />
      </div>
    </div>
  );
}

function LedgerTable({ rows }: { rows: readonly LedgerRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-text-muted">
            <th className="py-1 pr-3 font-medium">Kind</th>
            <th className="py-1 pr-3 font-medium">Balance</th>
            <th className="py-1 pr-3 font-medium">Credits</th>
            <th className="py-1 pr-3 font-medium">Reason</th>
            <th className="py-1 pr-3 font-medium">Actor</th>
            <th className="py-1 pr-3 font-medium">Paystack reference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="align-top text-text">
              <td className="py-1 pr-3">{row.kind}</td>
              <td className="py-1 pr-3">{row.balanceKind}</td>
              <td className="py-1 pr-3">{row.credits}</td>
              <td className="py-1 pr-3">{row.reason && row.reason !== "" ? row.reason : "—"}</td>
              <td className="py-1 pr-3">{row.actorEmail === "" ? "—" : row.actorEmail}</td>
              <td className="py-1 pr-3">{row.paystackReference ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function JobTable({ jobs }: { jobs: readonly BillingJob[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-text-muted">
            <th className="py-1 pr-3 font-medium">Stage</th>
            <th className="py-1 pr-3 font-medium">Status</th>
            <th className="py-1 pr-3 font-medium">Balance</th>
            <th className="py-1 pr-3 font-medium">Provider cost</th>
            <th className="py-1 pr-3 font-medium">Credit charge</th>
            <th className="py-1 pr-3 font-medium">Margin</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => {
            const flagged = liveChargeNotAboveCost({
              balanceKind: job.balanceKind,
              creditCharge: parseAmount(job.creditCharge) ?? Number.NaN,
              amountUsd: parseAmount(job.amountUsd),
            });
            return (
              <tr key={job.id} className="align-top text-text">
                <td className="py-1 pr-3">{job.stage}</td>
                <td className="py-1 pr-3">{job.status}</td>
                <td className="py-1 pr-3">{job.balanceKind}</td>
                <td className="py-1 pr-3">{job.amountUsd ?? "—"}</td>
                <td className="py-1 pr-3">{job.creditCharge}</td>
                <td className="py-1 pr-3">
                  {flagged ? "Live charge is not above the provider cost." : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
