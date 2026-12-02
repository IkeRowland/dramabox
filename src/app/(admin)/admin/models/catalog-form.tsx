"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../../components/ui/SecondaryButton";
import { TextField } from "../../../../components/ui/TextField";
import type { CatalogRecord, CatalogProvider } from "../../../../lib/models/store";
import { modelModalities, modelTiers } from "../../../../lib/models/rules";
import { saveCatalogRow, type ModelActionState } from "./actions";

const initialState: ModelActionState = null;

const selectClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

const templateClass =
  "min-h-28 w-full rounded-control border border-border bg-raised px-3 py-2 font-mono text-sm font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

function templateText(value: unknown): string {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return JSON.stringify(value, null, 2);
  }
  return "";
}

function amountValue(value: number | null): string {
  return value === null ? "" : String(value);
}

export function CatalogFields({
  idPrefix,
  providers,
  row,
}: {
  idPrefix: string;
  providers: readonly CatalogProvider[];
  row: CatalogRecord | null;
}) {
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
              {modality}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={`${idPrefix}-tier`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Tier
        <select id={`${idPrefix}-tier`} name="tier" defaultValue={row?.tier ?? "draft"} className={selectClass}>
          {modelTiers.map((tier) => (
            <option key={tier} value={tier}>
              {tier}
            </option>
          ))}
        </select>
      </label>
      <TextField
        id={`${idPrefix}-endpoint`}
        name="endpoint"
        label="Endpoint"
        type="text"
        defaultValue={row?.endpoint ?? ""}
        autoComplete="off"
        spellCheck={false}
        required
        maxLength={300}
      />
      <TextField
        id={`${idPrefix}-cost`}
        name="latestAmountUsd"
        label="Latest cost"
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        defaultValue={amountValue(row?.latestAmountUsd ?? null)}
      />
      <TextField
        id={`${idPrefix}-price`}
        name="creditPrice"
        label="Credit price"
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        defaultValue={amountValue(row?.creditPrice ?? null)}
      />
      <p className="text-sm text-text-muted">
        A live row needs a credit price above the stored cost. Sandbox can stay unpriced.
      </p>
      <label className="flex items-center gap-2 text-sm font-medium text-text">
        <input type="checkbox" name="live" value="on" defaultChecked={row?.liveEnabled ?? false} />
        Live
      </label>
      <label htmlFor={`${idPrefix}-template`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Request body
        <textarea
          id={`${idPrefix}-template`}
          name="inputTemplate"
          className={templateClass}
          defaultValue={templateText(row?.inputTemplate)}
          spellCheck={false}
          required
        />
      </label>
      <p className="text-sm text-text-muted">
        Stored as the catalog input template. Paste the request-body document.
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
        {pending ? "Saving…" : "Add row"}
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
    row.endpoint,
    row.latestAmountUsd ?? "",
    row.creditPrice ?? "",
    row.liveEnabled ? "live" : "sandbox",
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
          {pending ? "Saving…" : "Save row"}
        </PrimaryButton>
        <SecondaryButton type="submit" name="intent" value="retire" disabled={pending}>
          Retire
        </SecondaryButton>
      </div>
    </form>
  );
}
