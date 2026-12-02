"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../../components/ui/SecondaryButton";
import { TextField } from "../../../../components/ui/TextField";
import { updateProviderCredential, type ProviderActionState } from "./actions";

type AuthScheme = "bearer" | "x-api-key";
type KeyMode = "sandbox" | "production";

const initialState: ProviderActionState = null;

const selectClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function CredentialForm({
  providerId,
  providerName,
  baseUrl,
  authScheme,
  schemes,
  keyMode,
  hasCredential,
  formKey,
  baseHint,
}: {
  providerId: string;
  providerName: string;
  baseUrl: string;
  authScheme: AuthScheme;
  schemes: readonly AuthScheme[];
  keyMode: KeyMode | null;
  hasCredential: boolean;
  formKey: string;
  baseHint: string | null;
}) {
  const [state, action, pending] = useActionState(updateProviderCredential, initialState);
  const secretId = `secret-${providerId}`;
  const baseId = `base-${providerId}`;
  const schemeId = `scheme-${providerId}`;
  const modeId = `mode-${providerId}`;

  return (
    <form key={formKey} action={action} className="flex flex-col gap-3">
      <input type="hidden" name="providerId" value={providerId} />
      <input type="hidden" name="providerName" value={providerName} />
      <TextField
        id={baseId}
        name="baseUrl"
        label="Base URL"
        type="url"
        defaultValue={baseUrl}
        autoComplete="off"
        spellCheck={false}
        required
      />
      {baseHint ? <p className="text-sm text-text-muted">{baseHint}</p> : null}
      {schemes.length > 1 ? (
        <label htmlFor={schemeId} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
          Auth scheme
          <select id={schemeId} name="authScheme" defaultValue={authScheme} className={selectClass}>
            <option value="bearer">Bearer</option>
            <option value="x-api-key">x-api-key</option>
          </select>
        </label>
      ) : (
        <input type="hidden" name="authScheme" value={schemes[0] ?? "bearer"} />
      )}
      {providerId === "muapi" ? (
        <label htmlFor={modeId} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
          Key mode
          <select id={modeId} name="keyMode" defaultValue={keyMode ?? ""} className={selectClass} required>
            <option value="" disabled>
              Choose sandbox or production
            </option>
            <option value="sandbox">Sandbox</option>
            <option value="production">Production</option>
          </select>
        </label>
      ) : null}
      <TextField
        id={secretId}
        name="secret"
        label="Key"
        type="password"
        autoComplete="off"
        spellCheck={false}
        placeholder={hasCredential ? "Enter a new key to replace it" : "Enter a key"}
      />
      {state?.message ? (
        <p role="alert" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton type="submit" name="intent" value="save" disabled={pending}>
          Save
        </PrimaryButton>
        {hasCredential ? (
          <>
            <SecondaryButton type="submit" name="intent" value="test" disabled={pending}>
              Test connection
            </SecondaryButton>
            <SecondaryButton type="submit" name="intent" value="remove" disabled={pending}>
              Remove
            </SecondaryButton>
          </>
        ) : null}
      </div>
    </form>
  );
}
