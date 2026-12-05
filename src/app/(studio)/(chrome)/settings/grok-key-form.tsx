"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../../components/ui/SecondaryButton";
import { TextField } from "../../../../components/ui/TextField";
import { removeOrganizationGrokKey, saveOrganizationGrokKey, saveOrganizationGrokManagementKey, type GrokKeyActionState } from "./grok-key-actions";

const initialState: GrokKeyActionState = null;

export function GrokKeyForm() {
  const [saveState, saveAction, savePending] = useActionState(saveOrganizationGrokKey, initialState);

  return (
    <form action={saveAction} className="flex max-w-md flex-col gap-3">
      <TextField
        id="grok-key"
        name="grokKey"
        label="Grok key"
        type="password"
        autoComplete="off"
        spellCheck={false}
      />
      <p className="text-sm text-text-muted">Paste the key for this organization.</p>
      {saveState?.message ? (
        <p role="alert" className="text-sm text-text">
          {saveState.message}
        </p>
      ) : null}
      <div>
        <PrimaryButton type="submit" disabled={savePending}>
          {savePending ? "Saving…" : "Save"}
        </PrimaryButton>
      </div>
    </form>
  );
}

export function ManagementKeyForm() {
  const [saveState, saveAction, savePending] = useActionState(
    saveOrganizationGrokManagementKey,
    initialState,
  );

  return (
    <form action={saveAction} className="flex max-w-md flex-col gap-3">
      <TextField
        id="grok-management-key"
        name="managementKey"
        label="Management key"
        type="password"
        autoComplete="off"
        spellCheck={false}
      />
      <p className="text-sm text-text-muted">Balance uses a management key.</p>
      {saveState?.message ? (
        <p role="alert" className="text-sm text-text">
          {saveState.message}
        </p>
      ) : null}
      <div>
        <PrimaryButton type="submit" disabled={savePending}>
          {savePending ? "Saving…" : "Save"}
        </PrimaryButton>
      </div>
    </form>
  );
}

export function RemoveGrokKeyButton() {
  const [removeState, removeAction, removePending] = useActionState(
    removeOrganizationGrokKey,
    initialState,
  );

  return (
    <form action={removeAction}>
      {removeState?.message ? (
        <p role="alert" className="text-sm text-text">
          {removeState.message}
        </p>
      ) : null}
      <SecondaryButton type="submit" disabled={removePending}>
        {removePending ? "Removing…" : "Remove API Key"}
      </SecondaryButton>
    </form>
  );
}
