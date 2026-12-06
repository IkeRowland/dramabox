import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ApiError } from "../../../../lib/auth/require-member";
import { requirePlatformAdmin } from "../../../../lib/auth/require-platform-admin";
import {
  allowedAuthSchemes,
  formatSavedAt,
  keyModeLabel,
  maskedSuffix,
} from "../../../../lib/providers/credentials";
import { listProviders, ProviderStoreError } from "../../../../lib/providers/store";
import { AddProviderForm } from "./add-provider-form";
import { CredentialForm } from "./credential-form";

function baseHint(providerId: string): string | null {
  if (providerId === "openai") return "OpenAI API, or a compatible base URL.";
  if (providerId === "grok") return "An OpenAI-compatible base URL is allowed.";
  if (providerId === "muapi") {
    return "Generation uses the organization's Grok key. This credential is not used for a member's job.";
  }
  return null;
}

export default function ProvidersPage() {
  return (
    <Suspense fallback={<p className="px-6 py-8 text-sm text-text-muted">Loading providers…</p>}>
      <ProvidersConsole />
    </Suspense>
  );
}

export async function ProvidersConsole() {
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
  let rows: Awaited<ReturnType<typeof listProviders>> = [];
  try {
    rows = await listProviders();
  } catch (error) {
    loadError =
      error instanceof ProviderStoreError && error.code === "unavailable"
        ? "Stored credentials could not be loaded."
        : "Providers could not be loaded.";
  }

  return (
    <main className="mx-auto flex w-full max-w-[880px] flex-col gap-4 px-6 py-8">
      <section className="flex flex-col gap-2 rounded-card bg-raised p-6 shadow-card">
        <h1 className="text-sm font-medium text-text">Providers</h1>
        <p className="text-sm text-text-muted">
          Save a key for MuAPI, xAI Grok, Google Gemini, or OpenAI. Add another vendor with a name, a
          base URL, and bearer or x-api-key.
        </p>
      </section>

      {loadError ? (
        <p role="alert" className="text-sm text-text">
          {loadError}
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-4 rounded-card bg-raised p-6 shadow-card">
              <div className="flex flex-col gap-2">
                <h2 className="text-sm font-medium text-text">{row.name}</h2>
                <dl className="grid gap-2 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="text-text-muted">Base URL</dt>
                    <dd className="break-all text-text">{row.baseUrl}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Key</dt>
                    <dd className="text-text">{maskedSuffix(row.secretSuffix)}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Key mode</dt>
                    <dd className="text-text">{keyModeLabel(row.keyMode)}</dd>
                  </div>
                  <div>
                    <dt className="text-text-muted">Saved</dt>
                    <dd className="text-text">{formatSavedAt(row.updatedAt)}</dd>
                  </div>
                </dl>
              </div>
              <CredentialForm
                providerId={row.id}
                providerName={row.name}
                baseUrl={row.baseUrl}
                authScheme={row.authScheme}
                schemes={allowedAuthSchemes(row.id)}
                keyMode={row.keyMode}
                hasCredential={row.secretSuffix !== null}
                formKey={`${row.id}:${row.updatedAt ?? ""}:${row.baseUrl}:${row.authScheme}:${row.keyMode ?? ""}`}
                baseHint={baseHint(row.id)}
              />
            </li>
          ))}
        </ul>
      )}

      <section className="flex flex-col gap-3 rounded-card bg-raised p-6 shadow-card">
        <h2 className="text-sm font-medium text-text">Add a provider</h2>
        <AddProviderForm />
      </section>
    </main>
  );
}
