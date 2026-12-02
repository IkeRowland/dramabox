"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { TextField } from "../../../../components/ui/TextField";
import { createProvider, type ProviderActionState } from "./actions";

const initialState: ProviderActionState = null;

const selectClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function AddProviderForm() {
  const [state, action, pending] = useActionState(createProvider, initialState);

  return (
    <form action={action} className="flex flex-col gap-3">
      <TextField id="new-provider-name" name="name" label="Name" type="text" required />
      <TextField
        id="new-provider-base"
        name="baseUrl"
        label="Base URL"
        type="url"
        autoComplete="off"
        spellCheck={false}
        required
      />
      <label
        htmlFor="new-provider-scheme"
        className="flex w-full flex-col gap-2 text-sm font-medium text-text"
      >
        Auth scheme
        <select id="new-provider-scheme" name="authScheme" defaultValue="bearer" className={selectClass}>
          <option value="bearer">Bearer</option>
          <option value="x-api-key">x-api-key</option>
        </select>
      </label>
      {state?.message ? (
        <p role="alert" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={pending} className="self-start">
        {pending ? "Adding…" : "Add provider"}
      </PrimaryButton>
    </form>
  );
}
