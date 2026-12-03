import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ApiError } from "../../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../../lib/auth/require-platform-admin";
import {
  OperationsStoreError,
  readAttentionJob,
  type AttentionJobDetail,
} from "../../../../../lib/operations/store";

function text(value: string | null): string {
  return value === null || value === "" ? "—" : value;
}

export default function AdminJobPage({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  return (
    <Suspense fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading the job…</p>}>
      <AdminJob params={params} />
    </Suspense>
  );
}

export async function AdminJob({
  params,
}: {
  params: Promise<{ jobId: string }>;
}) {
  const { jobId } = await params;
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

  if (!z.uuid().safeParse(jobId).success) {
    return (
      <main className="mx-auto flex w-full max-w-[880px] flex-col gap-3 px-6 py-8">
        <p className="text-sm text-text">That job could not be found.</p>
      </main>
    );
  }

  let loadError: string | null = null;
  let job: AttentionJobDetail | null = null;
  try {
    job = await readAttentionJob(jobId);
  } catch (error) {
    loadError =
      error instanceof OperationsStoreError && error.code === "job_not_found"
        ? "That job could not be found."
        : error instanceof OperationsStoreError && error.code === "not_platform_admin"
          ? "You are not a super admin."
          : "That job could not be loaded.";
  }

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <Link
        href="/admin/jobs"
        className="self-start text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        Jobs
      </Link>
      {loadError || !job ? (
        <p role="alert" className="text-sm text-text">
          {loadError ?? "That job could not be loaded."}
        </p>
      ) : (
        <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
          <h1 className="text-sm font-medium text-text">{job.organizationName}</h1>
          <p className="text-sm text-text-muted">
            This record is read-only. Opening it does not send the job to a provider.
          </p>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-text-muted">Organization</dt>
              <dd className="text-text">{job.organizationName}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Stage</dt>
              <dd className="text-text">{job.stage}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Status</dt>
              <dd className="text-text">{job.status}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Balance</dt>
              <dd className="text-text">{job.balanceKind}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Failure reason</dt>
              <dd className="text-text">{text(job.failureReason)}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Failure code</dt>
              <dd className="text-text">{text(job.failureCode)}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Provider cost</dt>
              <dd className="text-text">{text(job.providerCost)}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Credit charge</dt>
              <dd className="text-text">{job.creditCharge}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Created</dt>
              <dd className="text-text">{job.createdAt}</dd>
            </div>
            <div>
              <dt className="text-text-muted">Updated</dt>
              <dd className="text-text">{job.updatedAt}</dd>
            </div>
          </dl>
        </section>
      )}
    </main>
  );
}
