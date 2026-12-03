import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { AdminChrome } from "../../../components/admin/AdminChrome";
import { GlobalHeader } from "../../../components/studio/GlobalHeader";
import { ThemePreference } from "../../../components/studio/ThemePreference";
import { ApiError } from "../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../lib/auth/require-platform-admin";
import { readMemberTheme } from "../../../lib/settings/member-theme";
import { SignOutForm } from "../../(studio)/sign-out-form";
import { setMemberTheme } from "../../(studio)/(chrome)/settings/actions";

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
      <GlobalHeader theme={theme} setTheme={setMemberTheme} showAdmin>
        <SignOutForm />
      </GlobalHeader>
      <AdminChrome>{children}</AdminChrome>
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
