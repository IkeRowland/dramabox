import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "../../lib/supabase/server";
import { SignOutForm } from "./sign-out-form";

export async function StudioLayout({ children }: { children: ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-zinc-200 px-6 py-3 dark:border-zinc-800">
        <p className="text-sm font-medium">DramaBox</p>
        <div className="flex items-center gap-4">
          <Link href="/projects" className="text-sm font-medium">
            Projects
          </Link>
          <Link href="/settings" className="text-sm font-medium">
            Members
          </Link>
          <SignOutForm />
        </div>
      </header>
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
