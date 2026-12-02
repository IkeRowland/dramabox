import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import { ModelStoreError, loadModelConsole } from "../../../../lib/models/store";
import { AddCatalogForm, EditCatalogForm } from "./catalog-form";
import { RouteForm } from "./route-form";

function money(value: number | null): string {
  return value === null ? "—" : String(value);
}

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
  try {
    consoleData = await loadModelConsole();
  } catch (error) {
    loadError =
      error instanceof ModelStoreError && error.code === "not_platform_admin"
        ? "You are not a super admin."
        : "The catalog could not be loaded.";
  }

  const providers = consoleData?.providers ?? [];
  const rows = consoleData?.rows ?? [];

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <section className="flex flex-col gap-2 rounded-card bg-raised p-6 shadow-card">
        <h1 className="text-sm font-medium text-text">Models</h1>
        <p className="text-sm text-text-muted">
          Add a catalog row, then assign one live row to each task and tier. Ingest and merge are not
          model tasks.
        </p>
      </section>

      {loadError ? (
        <p role="alert" className="text-sm text-text">
          {loadError}
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Add a row</h2>
            <AddCatalogForm providers={providers} />
          </section>

          <section className="flex flex-col gap-4">
            <h2 className="text-sm font-medium text-text">Catalog</h2>
            {rows.length === 0 ? (
              <p className="text-sm text-text-muted">No catalog rows yet.</p>
            ) : (
              <ul className="flex flex-col gap-4">
                {rows.map((row) => (
                  <li key={row.id} className="flex flex-col gap-4 rounded-card bg-raised p-6 shadow-card">
                    <div className="flex flex-col gap-2">
                      <h3 className="text-sm font-medium text-text">
                        {row.displayName === "" ? "Untitled row" : row.displayName}
                      </h3>
                      <dl className="grid gap-2 text-sm sm:grid-cols-2">
                        <div>
                          <dt className="text-text-muted">Provider</dt>
                          <dd className="text-text">{row.providerName ?? "—"}</dd>
                        </div>
                        <div>
                          <dt className="text-text-muted">Modality</dt>
                          <dd className="text-text">{row.modality}</dd>
                        </div>
                        <div>
                          <dt className="text-text-muted">Tier</dt>
                          <dd className="text-text">{row.tier}</dd>
                        </div>
                        <div>
                          <dt className="text-text-muted">Endpoint</dt>
                          <dd className="break-all text-text">{row.endpoint}</dd>
                        </div>
                        <div>
                          <dt className="text-text-muted">Latest cost</dt>
                          <dd className="text-text">{money(row.latestAmountUsd)}</dd>
                        </div>
                        <div>
                          <dt className="text-text-muted">Credit price</dt>
                          <dd className="text-text">{money(row.creditPrice)}</dd>
                        </div>
                        <div>
                          <dt className="text-text-muted">Live</dt>
                          <dd className="text-text">{row.liveEnabled ? "Live" : "Sandbox"}</dd>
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
              Each select lists live rows of the matching modality. Saving writes an audit event.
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
