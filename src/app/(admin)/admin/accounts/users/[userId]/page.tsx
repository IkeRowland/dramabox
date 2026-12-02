import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { accessActionCopy } from "../../../../../../lib/accounts/copy";
import { AccountStoreError, readUserAccount } from "../../../../../../lib/accounts/store";
import { ApiError } from "../../../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../../../lib/auth/require-platform-admin";
import { ConfirmAccessAction } from "../../confirm-action";

export default function UserAccountPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading the account…</p>}>
      <UserAccountRecord params={params} />
    </Suspense>
  );
}

export async function UserAccountRecord({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const { userId } = await params;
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

  if (!z.uuid().safeParse(userId).success) {
    return (
      <main className="mx-auto flex w-full max-w-[880px] flex-col gap-3 px-6 py-8">
        <p className="text-sm text-text">That account could not be found.</p>
      </main>
    );
  }

  let loadError: string | null = null;
  let account: Awaited<ReturnType<typeof readUserAccount>> | null = null;
  try {
    account = await readUserAccount(userId);
  } catch (error) {
    loadError =
      error instanceof AccountStoreError && error.code === "no_account"
        ? "That account could not be found."
        : error instanceof AccountStoreError && error.code === "not_platform_admin"
          ? "You are not a super admin."
          : "That account could not be loaded.";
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
          {loadError ?? "That account could not be loaded."}
        </p>
      ) : (
        <section className="flex flex-col gap-4 rounded-card bg-raised p-6 shadow-card">
          <h1 className="text-sm font-medium text-text">User</h1>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-text-muted">Email</dt>
              <dd className="text-text">{account.email === "" ? "No email" : account.email}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Account</dt>
              <dd className="text-text">{suspended ? "Suspended" : "Active"}</dd>
            </div>
          </dl>
          <div className="flex flex-col gap-2">
            <h2 className="text-sm font-medium text-text">Organizations</h2>
            {account.organizations.length === 0 ? (
              <p className="text-sm text-text-muted">This account is not in an organization.</p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {account.organizations.map((organization) => (
                  <li key={organization.organizationId}>
                    <Link
                      href={`/admin/accounts/organizations/${organization.organizationId}`}
                      className="font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {organization.name}
                    </Link>
                    <span className="text-text-muted"> · {organization.role}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {suspended ? (
            <ConfirmAccessAction
              intent="restore-user"
              label="Restore account"
              copy={accessActionCopy.restoreUser}
              userId={account.userId}
            />
          ) : (
            <ConfirmAccessAction
              intent="suspend-user"
              label="Suspend account"
              copy={accessActionCopy.suspendUser}
              userId={account.userId}
            />
          )}
        </section>
      )}
    </main>
  );
}
