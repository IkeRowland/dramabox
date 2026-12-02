import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError } from "../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../lib/auth/require-platform-admin";

export default function AdminPage() {
  return (
    <Suspense
      fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading the console…</p>}
    >
      <AdminHome />
    </Suspense>
  );
}

export async function AdminHome() {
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

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <section className="flex flex-col gap-2 rounded-card bg-raised p-6 shadow-card">
        <h1 className="text-sm font-medium text-text">Operations</h1>
        <p className="text-sm text-text">{admin.email}</p>
        <p className="text-sm text-text-muted">
          Models, access, and pricing arrive in the following stories.
        </p>
        <div className="flex gap-4">
          <Link
            href="/admin/accounts"
            className="self-start text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Accounts
          </Link>
          <Link
            href="/admin/models"
            className="self-start text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Models
          </Link>
          <Link
            href="/admin/providers"
            className="self-start text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Providers
          </Link>
        </div>
      </section>
    </main>
  );
}
