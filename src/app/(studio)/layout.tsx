import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import {
  AccountStatusUnavailable,
  SuspendedAccount,
} from "../../components/studio/SuspendedAccount";
import { ThemePreference } from "../../components/studio/ThemePreference";
import { readMemberTheme } from "../../lib/settings/member-theme";
import { createClient } from "../../lib/supabase/server";

export async function StudioLayout({ children }: { children: ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const suspension = await supabase.rpc("caller_is_suspended");
  if (suspension.error) return <AccountStatusUnavailable />;
  if (suspension.data === true) return <SuspendedAccount />;

  const theme = await readMemberTheme();

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {theme ? <ThemePreference theme={theme} /> : null}
      {children}
    </div>
  );
}

export default function StudioRouteLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<p className="px-6 py-16 text-sm">Checking your session…</p>}>
      <StudioLayout>{children}</StudioLayout>
    </Suspense>
  );
}
