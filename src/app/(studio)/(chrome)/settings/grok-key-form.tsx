"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../../components/ui/SecondaryButton";
import { TextField } from "../../../../components/ui/TextField";
import { removeOrganizationGrokKey, saveOrganizationGrokKey, type GrokKeyActionState } from "./grok-key-actions";

const initialState: GrokKeyActionState = null;

export function GrokKeyForm() {
  const [saveState, saveAction, savePending] = useActionState(saveOrganizationGrokKey, initialState);
  const [removeState, removeAction, removePending] = useActionState(
    removeOrganizationGrokKey,
    initialState,
  );

  return (
    <div className="flex flex-col gap-4">
      <form action={saveAction} className="flex max-w-md flex-col gap-3">
        <TextField
          id="grok-key"
          name="grokKey"
          label="Grok key"
          type="password"
          autoComplete="off"
          spellCheck={false}
        />
        <p className="text-sm text-text-muted">Leave this blank to keep the saved key.</p>
        {saveState?.message ? (
          <p role="alert" className="text-sm text-text">
            {saveState.message}
          </p>
        ) : null}
        <div>
          <PrimaryButton type="submit" disabled={savePending || removePending}>
            {savePending ? "Saving…" : "Save"}
          </PrimaryButton>
        </div>
      </form>
      <form action={removeAction}>
        {removeState?.message ? (
          <p role="alert" className="text-sm text-text">
            {removeState.message}
          </p>
        ) : null}
        <SecondaryButton type="submit" disabled={savePending || removePending}>
          {removePending ? "Removing…" : "Remove"}
        </SecondaryButton>
      </form>
    </div>
  );
}
