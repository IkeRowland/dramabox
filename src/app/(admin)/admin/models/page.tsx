import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import { modalityLabels } from "../../../../lib/models/setup";
import { ModelStoreError, loadModelConsole, type CatalogProvider } from "../../../../lib/models/store";
import { maskedSuffix } from "../../../../lib/providers/credentials";
import { listProviders } from "../../../../lib/providers/store";
import { AddCatalogForm, EditCatalogForm } from "./catalog-form";
import { RouteForm } from "./route-form";

export default function ModelsPage() {
  return (
    <Suspense fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading models…</p>}>
      <ModelsConsole />
    </Suspense>
  );
}

export async function ModelsConsole() {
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
  let consoleData: Awaited<ReturnType<typeof loadModelConsole>> | null = null;
  let directory: Awaited<ReturnType<typeof listProviders>> = [];
  const [catalogResult, directoryResult] = await Promise.allSettled([loadModelConsole(), listProviders()]);
  if (catalogResult.status === "fulfilled") {
    consoleData = catalogResult.value;
  } else {
    const error = catalogResult.reason;
    loadError =
      error instanceof ModelStoreError && error.code === "not_platform_admin"
        ? "You are not a super admin."
        : "The catalog could not be loaded.";
  }
  if (directoryResult.status === "fulfilled") directory = directoryResult.value;
  const savedKeys = new Map(directory.map((provider) => [provider.id, provider.secretSuffix]));
  const providers: CatalogProvider[] = (consoleData?.providers ?? []).map((provider) => ({
    ...provider,
    keySaved: (savedKeys.get(provider.id) ?? null) !== null,
  }));
  const rows = consoleData?.rows ?? [];

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <section className="flex flex-col gap-2 rounded-card bg-raised p-6 shadow-card">
        <h1 className="text-sm font-medium text-text">Models</h1>
        <p className="text-sm text-text-muted">
          Choose a provider, name the model, pick what it makes, and paste the key. Saving checks the
          key and fills any empty task of that kind. Ingest and merge are not model tasks.
        </p>
      </section>

      {loadError ? (
        <p role="alert" className="text-sm text-text">
          {loadError}
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Add a model</h2>
            <AddCatalogForm providers={providers} />
          </section>

          <section className="flex flex-col gap-4">
            <h2 className="text-sm font-medium text-text">Saved models</h2>
            {rows.length === 0 ? (
              <p className="text-sm text-text-muted">No models yet.</p>
            ) : (
              <ul className="flex flex-col gap-4">
                {rows.map((row) => (
                  <li key={row.id} className="flex flex-col gap-4 rounded-card bg-raised p-6 shadow-card">
                    <div className="flex flex-col gap-2">
                      <h3 className="text-sm font-medium text-text">
                        {row.displayName === "" ? "Untitled model" : row.displayName}
                      </h3>
                      <dl className="grid gap-2 text-sm sm:grid-cols-2">
                        <div>
                          <dt className="text-text-muted">Provider</dt>
                          <dd className="text-text">{row.providerName ?? "—"}</dd>
                        </div>
                        <div>
                          <dt className="text-text-muted">Modality</dt>
                          <dd className="text-text">{modalityLabels[row.modality]}</dd>
                        </div>
                        <div>
                          <dt className="text-text-muted">Tier</dt>
                          <dd className="text-text">{row.tier === "draft" ? "Draft" : "Final"}</dd>
                        </div>
                        <div>
                          <dt className="text-text-muted">Key</dt>
                          <dd className="text-text">
                            {maskedSuffix(row.providerId ? (savedKeys.get(row.providerId) ?? null) : null)}
                          </dd>
                        </div>
                      </dl>
                    </div>
                    <EditCatalogForm providers={providers} row={row} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Task routes</h2>
            <p className="text-sm text-text-muted">
              A saved model fills each empty task of its modality and tier. Change a task here when you
              want a different model.
            </p>
            <RouteForm
              rows={rows.map((row) => ({
                id: row.id,
                modality: row.modality,
                displayName: row.displayName,
                liveEnabled: row.liveEnabled,
                retiredAt: row.retiredAt,
              }))}
              routes={consoleData?.routes ?? []}
            />
          </section>
        </>
      )}
    </main>
  );
}
