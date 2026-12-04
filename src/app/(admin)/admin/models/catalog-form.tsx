"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../../components/ui/SecondaryButton";
import { TextField } from "../../../../components/ui/TextField";
import type { CatalogRecord, CatalogProvider } from "../../../../lib/models/store";
import { modalityLabels } from "../../../../lib/models/setup";
import { modelModalities, modelTiers } from "../../../../lib/models/rules";
import { saveCatalogRow, type ModelActionState } from "./actions";

const initialState: ModelActionState = null;

const selectClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

const tierLabels = { draft: "Draft", final: "Final" } as const;

export function CatalogFields({
  idPrefix,
  providers,
  row,
}: {
  idPrefix: string;
  providers: readonly CatalogProvider[];
  row: CatalogRecord | null;
}) {
  const savedKey = row?.providerId
    ? providers.some((provider) => provider.id === row.providerId && provider.keySaved)
    : false;

  return (
    <>
      <input type="hidden" name="modelId" value={row?.id ?? ""} />
      <label htmlFor={`${idPrefix}-provider`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Provider
        <select
          id={`${idPrefix}-provider`}
          name="providerId"
          defaultValue={row?.providerId ?? ""}
          className={selectClass}
          required
        >
          <option value="" disabled>
            Choose a provider
          </option>
          {providers.map((provider) => (
            <option key={provider.id} value={provider.id}>
              {provider.name}
            </option>
          ))}
        </select>
      </label>
      <TextField
        id={`${idPrefix}-name`}
        name="displayName"
        label="Display name"
        type="text"
        defaultValue={row?.displayName ?? ""}
        required
        maxLength={80}
      />
      <label htmlFor={`${idPrefix}-modality`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Modality
        <select
          id={`${idPrefix}-modality`}
          name="modality"
          defaultValue={row?.modality ?? "chat"}
          className={selectClass}
        >
          {modelModalities.map((modality) => (
            <option key={modality} value={modality}>
              {modalityLabels[modality]}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={`${idPrefix}-tier`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Tier
        <select id={`${idPrefix}-tier`} name="tier" defaultValue={row?.tier ?? "draft"} className={selectClass}>
          {modelTiers.map((tier) => (
            <option key={tier} value={tier}>
              {tierLabels[tier]}
            </option>
          ))}
        </select>
      </label>
      <TextField
        id={`${idPrefix}-key`}
        name="secret"
        label="Key"
        type="password"
        autoComplete="new-password"
        spellCheck={false}
        placeholder={savedKey ? "Paste a new key to replace the saved one" : "Paste the key"}
      />
      <p className="text-sm text-text-muted">
        {savedKey
          ? "A key is already saved for this provider. Leave this blank to keep it."
          : "Paste the key from the provider. Leave it blank when that provider already has a saved key."}
      </p>
    </>
  );
}

export function AddCatalogForm({ providers }: { providers: readonly CatalogProvider[] }) {
  const [state, action, pending] = useActionState(saveCatalogRow, initialState);

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="intent" value="save" />
      <CatalogFields idPrefix="new-model" providers={providers} row={null} />
      {state?.message ? (
        <p role="alert" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Add model"}
      </PrimaryButton>
    </form>
  );
}

export function EditCatalogForm({
  providers,
  row,
}: {
  providers: readonly CatalogProvider[];
  row: CatalogRecord;
}) {
  const [state, action, pending] = useActionState(saveCatalogRow, initialState);
  const formKey = [
    row.id,
    row.providerId ?? "",
    row.displayName,
    row.modality,
    row.tier,
    row.retiredAt ?? "",
  ].join(":");

  if (row.retiredAt) {
    return <p className="text-sm text-text-muted">Retired</p>;
  }

  return (
    <form key={formKey} action={action} className="flex flex-col gap-3">
      <CatalogFields idPrefix={`model-${row.id}`} providers={providers} row={row} />
      {state?.message ? (
        <p role="alert" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton type="submit" name="intent" value="save" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </PrimaryButton>
        <SecondaryButton type="submit" name="intent" value="retire" disabled={pending}>
          Retire
        </SecondaryButton>
      </div>
    </form>
  );
}
