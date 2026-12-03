import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import { listAttentionJobs, OperationsStoreError, type AttentionJob } from "../../../../lib/operations/store";

function cost(value: string | null): string {
  return value === null || value === "" ? "—" : value;
}

export default function AdminJobsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading jobs…</p>}>
      <AdminJobs />
    </Suspense>
  );
}

export async function AdminJobs() {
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

  let loadError: string | null = null;
  let jobs: AttentionJob[] = [];
  try {
    jobs = await listAttentionJobs();
  } catch (error) {
    loadError =
      error instanceof OperationsStoreError && error.code === "not_platform_admin"
        ? "You are not a super admin."
        : "Jobs could not be loaded.";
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
        <h1 className="text-sm font-medium text-text">Failed and recoverable jobs</h1>
        <p className="text-sm text-text-muted">Newest first. Opening a job does not send it to a provider.</p>
        {loadError ? (
          <p role="alert" className="text-sm text-text">
            {loadError}
          </p>
        ) : jobs.length === 0 ? (
          <p className="text-sm text-text-muted">No failed or recoverable jobs.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-text-muted">
                  <th className="py-1 pr-3 font-medium">Organization</th>
                  <th className="py-1 pr-3 font-medium">Stage</th>
                  <th className="py-1 pr-3 font-medium">Failure reason</th>
                  <th className="py-1 pr-3 font-medium">Provider cost</th>
                  <th className="py-1 pr-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id} className="align-top text-text">
                    <td className="py-1 pr-3">
                      <Link
                        href={`/admin/jobs/${job.id}`}
                        className="font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        {job.organizationName}
                      </Link>
                    </td>
                    <td className="py-1 pr-3">{job.stage}</td>
                    <td className="py-1 pr-3">{job.failureReason && job.failureReason !== "" ? job.failureReason : "—"}</td>
                    <td className="py-1 pr-3">{cost(job.providerCost)}</td>
                    <td className="py-1 pr-3">{job.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
