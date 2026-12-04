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
import { formatPeriodEnd } from "../../../../../../lib/billing/period";
import { grantLengthLabel, grantPlanLabel, type PlanGrant } from "../../../../../../lib/billing/plan-grant";
import type { OwnSubscription } from "../../../../../../lib/billing/subscription";
import {
  BillingStoreError,
  listOrganizationPlanGrants,
  readOpenPlanGrant,
  readOrganizationBilling,
  readOwnSubscription,
  type BillingJob,
  type OrganizationBilling,
} from "../../../../../../lib/billing/store";
import { readOrganizationGrokKeyStatus } from "../../../../../../lib/organizations/grok-key";
import { maskedSuffix } from "../../../../../../lib/providers/credentials";
import { ConfirmAccessAction } from "../../confirm-action";
import { GrantPlanForm, WithdrawGrantForm } from "./grant-form";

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
  let grants: PlanGrant[] = [];
  let grantError: string | null = null;
  let subscription: OwnSubscription | null = null;
  let openGrant: Awaited<ReturnType<typeof readOpenPlanGrant>> = null;
  if (account) {
    try {
      billing = await readOrganizationBilling(account.organizationId);
    } catch (error) {
      billingError =
        error instanceof BillingStoreError && error.code === "not_platform_admin"
          ? "You are not a super admin."
          : "Jobs could not be loaded.";
    }
    try {
      [grants, subscription, openGrant] = await Promise.all([
        listOrganizationPlanGrants(account.organizationId),
        readOwnSubscription(account.organizationId),
        readOpenPlanGrant(account.organizationId),
      ]);
    } catch (error) {
      grantError =
        error instanceof BillingStoreError && error.code === "not_platform_admin"
          ? "You are not a super admin."
          : "Plan grants could not be loaded.";
    }
  }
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
              <dt className="text-text-muted">Plan</dt>
              <dd className="text-text">{paidPlanLine(subscription)}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Grant</dt>
              <dd className="text-text">{openGrant ? grantSummary(openGrant) : "None"}</dd>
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
          {grantError ? (
            <p role="alert" className="text-sm text-text">
              {grantError}
            </p>
          ) : (
            <PlanGrantRecord organizationId={account.organizationId} grants={grants} />
          )}
          {billingError ? (
            <p role="alert" className="text-sm text-text">
              {billingError}
            </p>
          ) : billing ? (
            <JobRecord jobs={billing.jobs} />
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

function paidPlanLine(subscription: OwnSubscription | null): string {
  if (!subscription || subscription.status === "incomplete") return "No paid plan";
  const name = subscription.interval === "annual" ? "Annual" : "Monthly";
  const end = subscription.currentPeriodEnd ? formatPeriodEnd(subscription.currentPeriodEnd) : null;
  if (subscription.status === "active" && end) return `${name} until ${end}`;
  if (subscription.status === "cancelled" && end) return `${name} cancelled, access until ${end}`;
  if (subscription.status === "past_due") return `${name} past due`;
  return `${name} is ${subscription.status}`;
}

function grantSummary(grant: {
  planInterval: PlanGrant["planInterval"];
  term: PlanGrant["term"];
  quantity: number | null;
  endsAt: string | null;
}): string {
  const name = grantPlanLabel(grant.planInterval);
  if (grant.term === "unlimited" || grant.endsAt == null) return `${name} · unlimited`;
  return `${name} · ${grantLengthLabel(grant.term, grant.quantity)} · until ${formatPeriodEnd(grant.endsAt)}`;
}

function PlanGrantRecord({
  organizationId,
  grants,
}: {
  organizationId: string;
  grants: readonly PlanGrant[];
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-text">Plan grants</h2>
        {grants.length === 0 ? (
          <p className="text-sm text-text-muted">No plan grants yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {grants.map((grant) => (
              <li key={grant.id} className="flex flex-col gap-2 text-sm text-text">
                <p>
                  {grantPlanLabel(grant.planInterval)} · {grantLengthLabel(grant.term, grant.quantity)}
                  {grant.withdrawnAt ? " · withdrawn" : grant.open ? "" : " · ended"}
                  {!grant.withdrawnAt && grant.endsAt ? ` · until ${formatPeriodEnd(grant.endsAt)}` : ""}
                </p>
                <p className="text-text-muted">{grant.reason}</p>
                {grant.open ? (
                  <WithdrawGrantForm organizationId={organizationId} grantId={grant.id} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium text-text">Grant a plan</h2>
        <GrantPlanForm organizationId={organizationId} />
      </div>
    </div>
  );
}

function JobRecord({ jobs }: { jobs: readonly BillingJob[] }) {
  return (
    <div className="flex flex-col gap-2">
      <h2 className="text-sm font-medium text-text">Jobs</h2>
      {jobs.length === 0 ? (
        <p className="text-sm text-text-muted">No jobs yet.</p>
      ) : (
        <JobTable jobs={jobs} />
      )}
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
            <th className="py-1 pr-3 font-medium">Provider cost</th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <tr key={job.id} className="align-top text-text">
              <td className="py-1 pr-3">{job.stage}</td>
              <td className="py-1 pr-3">{job.status}</td>
              <td className="py-1 pr-3">{job.amountUsd ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
