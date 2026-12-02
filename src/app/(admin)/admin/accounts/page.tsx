import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { TextField } from "../../../../components/ui/TextField";
import { AccountStoreError, searchAccounts } from "../../../../lib/accounts/store";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";

function first(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" ? raw.trim().slice(0, 200) : "";
}

function pageNumber(value: string | string[] | undefined): number {
  const raw = first(value);
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1) return 1;
  return Math.min(parsed, 10000);
}

function directoryHref(query: string, page: number): string {
  const params = new URLSearchParams();
  if (query !== "") params.set("q", query);
  if (page > 1) params.set("page", String(page));
  const text = params.toString();
  return text === "" ? "/admin/accounts" : `/admin/accounts?${text}`;
}

export default function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading accounts…</p>}>
      <AccountsDirectory searchParams={searchParams} />
    </Suspense>
  );
}

export async function AccountsDirectory({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>;
}) {
  const query = await searchParams;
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

  const q = first(query.q);
  const page = pageNumber(query.page);
  let loadError: string | null = null;
  let directory: Awaited<ReturnType<typeof searchAccounts>> | null = null;

  try {
    directory = await searchAccounts(q, page);
  } catch (error) {
    loadError =
      error instanceof AccountStoreError && error.code === "not_platform_admin"
        ? "You are not a super admin."
        : "Accounts could not be loaded.";
  }

  const users = directory?.users.rows ?? [];
  const organizations = directory?.organizations.rows ?? [];
  const userTotal = directory?.users.total ?? 0;
  const organizationTotal = directory?.organizations.total ?? 0;
  const pageSize = directory?.pageSize ?? 20;
  const hasNext = userTotal > page * pageSize || organizationTotal > page * pageSize;

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
        <h1 className="text-sm font-medium text-text">Accounts</h1>
        <p className="text-sm text-text-muted">
          Search by email or organization name. Opening a record does not sign you in as that
          account.
        </p>
        <form method="get" className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <TextField id="account-search" name="q" label="Search" defaultValue={q} />
          <PrimaryButton type="submit">Search</PrimaryButton>
        </form>
      </section>

      {loadError ? (
        <p role="alert" className="text-sm text-text">
          {loadError}
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Users</h2>
            {users.length === 0 ? (
              <p className="text-sm text-text-muted">No users match that search.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {users.map((user) => (
                  <li key={user.userId} className="flex items-center justify-between gap-3 text-sm">
                    <Link
                      href={`/admin/accounts/users/${user.userId}`}
                      className="font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {user.email === "" ? "No email" : user.email}
                    </Link>
                    <span className="text-text-muted">{user.suspended ? "Suspended" : "Active"}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Organizations</h2>
            {organizations.length === 0 ? (
              <p className="text-sm text-text-muted">No organizations match that search.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {organizations.map((organization) => (
                  <li
                    key={organization.organizationId}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <Link
                      href={`/admin/accounts/organizations/${organization.organizationId}`}
                      className="font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {organization.name}
                    </Link>
                    <span className="text-text-muted">
                      {organization.suspended ? "Suspended" : "Active"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {page > 1 || hasNext ? (
            <nav aria-label="Account pages" className="flex gap-4 text-sm">
              {page > 1 ? (
                <Link
                  href={directoryHref(q, page - 1)}
                  className="font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Previous
                </Link>
              ) : null}
              {hasNext ? (
                <Link
                  href={directoryHref(q, page + 1)}
                  className="font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Next
                </Link>
              ) : null}
            </nav>
          ) : null}
        </>
      )}
    </main>
  );
}
