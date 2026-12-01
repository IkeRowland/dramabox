import { Suspense } from "react";
import { redirect } from "next/navigation";
import { createClient } from "../../../../../lib/supabase/server";
import { NewProjectForm } from "./new-project-form";

export default function NewProjectPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-16">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">New Project</h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Name the project, set the visual style, and choose 16:9 or 9:16.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm">Loading new project…</p>}>
        <NewProjectGate />
      </Suspense>
    </main>
  );
}

async function NewProjectGate() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/sign-in");

  const membership = await supabase
    .from("memberships")
    .select("organization_id")
    .eq("user_id", data.user.id);

  if (membership.error) {
    return (
      <p role="alert" className="text-sm">
        Your membership could not be loaded.
      </p>
    );
  }

  if (!membership.data || membership.data.length === 0) {
    redirect("/settings");
  }

  if (membership.data.length !== 1) {
    return (
      <p role="alert" className="text-sm">
        You cannot open projects for this account.
      </p>
    );
  }

  return <NewProjectForm />;
}
