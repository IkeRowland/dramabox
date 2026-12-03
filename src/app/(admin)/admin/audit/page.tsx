import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../../components/ui/SecondaryButton";
import { TextField } from "../../../../components/ui/TextField";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import { auditActions, knownAuditAction } from "../../../../lib/operations/audit-actions";
import { firstQuery } from "../../../../lib/operations/period";
import {
  listExportOrganizations,
  OperationsStoreError,
  searchAuditEvents,
  type AuditEventRow,
  type ExportOrganization,
} from "../../../../lib/operations/store";

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

export default function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    actor?: string | string[];
    action?: string | string[];
    date?: string | string[];
  }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading the audit log…</p>}>
      <AdminAudit searchParams={searchParams} />
    </Suspense>
  );
}

export async function AdminAudit({
  searchParams,
}: {
  searchParams: Promise<{
    actor?: string | string[];
    action?: string | string[];
    date?: string | string[];
  }>;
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

  const actor = firstQuery(query.actor);
  const requestedAction = firstQuery(query.action);
  const action = knownAuditAction(requestedAction) ? requestedAction : "";
  const requestedDate = firstQuery(query.date);
  const date = dayPattern.test(requestedDate) ? requestedDate : "";

  let loadError: string | null = null;
  let events: AuditEventRow[] = [];
  let organizations: ExportOrganization[] = [];
  try {
    [events, organizations] = await Promise.all([
      searchAuditEvents({ actor, action, onDate: date }),
      listExportOrganizations(),
    ]);
  } catch (error) {
    loadError =
      error instanceof OperationsStoreError && error.code === "not_platform_admin"
        ? "You are not a super admin."
        : "The audit log could not be loaded.";
  }

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <Link
        href="/admin"
        className="self-start text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        Operations
      </Link>
      <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
        <h1 className="text-sm font-medium text-text">Audit log</h1>
        <form method="get" action="/admin/audit" className="flex flex-col gap-3">
          <TextField id="audit-actor" name="actor" label="Actor" defaultValue={actor} />
          <label htmlFor="audit-action" className="flex w-full flex-col gap-2 text-sm font-medium text-text">
            Action
            <select
              id="audit-action"
              name="action"
              defaultValue={action}
              className="h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <option value="">All actions</option>
              {auditActions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <TextField id="audit-date" name="date" label="Date" type="date" defaultValue={date} />
          <PrimaryButton type="submit">Show events</PrimaryButton>
        </form>
      </section>

      {loadError ? (
        <p role="alert" className="text-sm text-text">
          {loadError}
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Events</h2>
            {events.length === 0 ? (
              <p className="text-sm text-text-muted">No audit events match those filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-text-muted">
                      <th className="py-1 pr-3 font-medium">Time</th>
                      <th className="py-1 pr-3 font-medium">Actor</th>
                      <th className="py-1 pr-3 font-medium">Action</th>
                      <th className="py-1 pr-3 font-medium">Summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event) => (
                      <tr key={event.id} className="align-top text-text">
                        <td className="py-1 pr-3">{event.createdAt}</td>
                        <td className="py-1 pr-3">{event.actorEmail === "" ? "—" : event.actorEmail}</td>
                        <td className="py-1 pr-3">{event.action}</td>
                        <td className="py-1 pr-3">{event.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Export</h2>
            <p className="text-sm text-text-muted">
              Download one organization&apos;s ledger and jobs. The file has ids, times, amounts,
              statuses, and reasons.
            </p>
            {organizations.length === 0 ? (
              <p className="text-sm text-text-muted">No organizations to export.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {organizations.map((organization) => (
                  <li key={organization.organizationId} className="flex items-center justify-between gap-3">
                    <span className="text-sm text-text">{organization.name}</span>
                    <form method="post" action={`/api/admin/organizations/${organization.organizationId}/export`}>
                      <SecondaryButton type="submit">Export CSV</SecondaryButton>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}
