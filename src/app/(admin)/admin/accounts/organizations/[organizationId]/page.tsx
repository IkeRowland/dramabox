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
