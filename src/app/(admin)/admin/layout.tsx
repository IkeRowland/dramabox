import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DramaBoxMark } from "../../../components/studio/DramaBoxMark";
import { ThemePreference } from "../../../components/studio/ThemePreference";
import { ApiError } from "../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../lib/auth/require-platform-admin";
import { readMemberTheme } from "../../../lib/settings/member-theme";

function AdminHeader() {
  return (
    <header className="sticky top-0 z-20 flex h-14 w-full shrink-0 items-center justify-between gap-4 border-b border-border bg-[color-mix(in_srgb,var(--base)_75%,transparent)] px-4">
      <div className="flex min-w-0 items-center gap-3">
        <DramaBoxMark />
        <Link href="/admin" className="text-sm font-medium text-text">Admin</Link>
      </div>
      <nav aria-label="Admin" className="flex items-center gap-1 overflow-x-auto">
        <Link
          href="/admin/jobs"
          className="inline-flex h-8 items-center rounded-pill px-3 text-sm font-medium text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Jobs
        </Link>
        <Link
          href="/admin/audit"
          className="inline-flex h-8 items-center rounded-pill px-3 text-sm font-medium text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Audit
        </Link>
        <Link
          href="/admin/accounts"
          className="inline-flex h-8 items-center rounded-pill px-3 text-sm font-medium text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Accounts
        </Link>
        <Link
          href="/admin/billing"
          className="inline-flex h-8 items-center rounded-pill px-3 text-sm font-medium text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Billing
        </Link>
        <Link
          href="/admin/models"
          className="inline-flex h-8 items-center rounded-pill px-3 text-sm font-medium text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Models
        </Link>
        <Link
          href="/admin/providers"
          className="inline-flex h-8 items-center rounded-pill px-3 text-sm font-medium text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Providers
        </Link>
        <Link
          href="/projects"
          className="inline-flex h-8 items-center rounded-pill px-3 text-sm font-medium text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          Projects
        </Link>
      </nav>
    </header>
  );
}

export async function AdminLayout({ children }: { children: ReactNode }) {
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

  if (redirectTo) redirect(redirectTo);

  const theme = await readMemberTheme();

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {theme ? <ThemePreference theme={theme} /> : null}
      <AdminHeader />
      {children}
    </div>
  );
}

export default function AdminRouteLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm">Checking your session…</p>}>
      <AdminLayout>{children}</AdminLayout>
    </Suspense>
  );
}
