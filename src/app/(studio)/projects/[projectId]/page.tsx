import { Suspense } from "react";

export default function ProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-3 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Project</h1>
      <Suspense fallback={<p className="text-sm">Loading project…</p>}>
        <ProjectPlaceholder params={params} />
      </Suspense>
    </main>
  );
}

async function ProjectPlaceholder({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  return (
    <p className="text-sm text-zinc-600 dark:text-zinc-400">
      You are signed in. Project {projectId} is a placeholder.
    </p>
  );
}
