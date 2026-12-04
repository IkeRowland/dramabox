import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import { customerCredits } from "../../../../lib/billing/markup";
import { markupFromTemplates, planSlotOf, productionPlan, slotQuote, taskLabels } from "../../../../lib/models/plan";
import { ModelStoreError, loadModelConsole } from "../../../../lib/models/store";
import { maskedSuffix } from "../../../../lib/providers/credentials";
import { listProviders } from "../../../../lib/providers/store";
import { ProviderPlanForm } from "./catalog-form";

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

  const rows = consoleData?.rows ?? [];
  const markup = markupFromTemplates(rows.map((row) => row.inputTemplate));
  const muapi = directory.find((provider) => provider.id === "muapi");
  const grok = directory.find((provider) => provider.id === "grok");

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <section className="flex flex-col gap-2 rounded-card bg-raised p-6 shadow-card">
        <h1 className="text-sm font-medium text-text">Models</h1>
        <p className="text-sm text-text-muted">
          MuAPI is the approved path. Grok is the draft path, called directly so a preview does not pay MuAPI&apos;s
          markup. Paste both keys and set the markup. Final rewrites, draft lines, and lip-sync are included because
          every task needs a model, and Grok cannot lip-sync a line that was already approved.
        </p>
      </section>

      {loadError ? (
        <p role="alert" className="text-sm text-text">
          {loadError}
        </p>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Keys and markup</h2>
            <ProviderPlanForm
              markup={markup}
              muapiSaved={maskedSuffix(muapi?.secretSuffix ?? null)}
              grokSaved={maskedSuffix(grok?.secretSuffix ?? null)}
            />
            {muapi?.keyMode === "production" ? (
              <p className="text-sm text-text-muted">
                The saved MuAPI key is a production key. Sandbox jobs will not spend it.
              </p>
            ) : null}
          </section>

          <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
            <h2 className="text-sm font-medium text-text">Assigned tasks</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-text-muted">
                    <th className="py-2 pr-3 font-medium">Tasks</th>
                    <th className="py-2 pr-3 font-medium">Tier</th>
                    <th className="py-2 pr-3 font-medium">Provider</th>
                    <th className="py-2 pr-3 font-medium">Model</th>
                    <th className="py-2 pr-3 font-medium">Use</th>
                    <th className="py-2 font-medium">Credits</th>
                  </tr>
                </thead>
                <tbody>
                  {productionPlan.map((slot) => {
                    const saved = rows.find(
                      (row) => row.retiredAt === null && planSlotOf(row.inputTemplate) === slot.slot,
                    );
                    const quote = slotQuote(slot, saved?.latestAmountUsd ?? null);
                    const credits = saved?.creditPrice ?? customerCredits(quote.usd, markup);
                    return (
                      <tr key={slot.slot} className="border-t border-border text-text">
                        <td className="py-2 pr-3">{taskLabels(slot.stages)}</td>
                        <td className="py-2 pr-3">{slot.tier === "draft" ? "Draft" : "Final"}</td>
                        <td className="py-2 pr-3">{slot.providerId === "muapi" ? "MuAPI" : "Grok"}</td>
                        <td className="py-2 pr-3">{slot.displayName}</td>
                        <td className="py-2 pr-3">{slot.purpose}</td>
                        <td className="py-2">{credits ?? "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </main>
  );
}
