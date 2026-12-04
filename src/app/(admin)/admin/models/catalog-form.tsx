"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { TextField } from "../../../../components/ui/TextField";
import { saveProviderPlan, type ModelActionState } from "./actions";

const initialState: ModelActionState = null;

export function ProviderPlanForm({
  markup,
  muapiSaved,
  grokSaved,
}: {
  markup: number;
  muapiSaved: string;
  grokSaved: string;
}) {
  const [state, action, pending] = useActionState(saveProviderPlan, initialState);

  return (
    <form action={action} className="flex flex-col gap-3">
      <TextField
        id="markup"
        name="markupPercent"
        label="Markup"
        type="number"
        inputMode="decimal"
        min={0}
        max={1000}
        step="any"
        defaultValue={String(markup)}
        required
      />
      <p className="text-sm text-text-muted">
        Percent added to the provider&apos;s USD cost. 50 charges one and a half times that cost. One credit is one
        US cent.
      </p>
      <TextField
        id="muapi-secret"
        name="muapiSecret"
        label="MuAPI key"
        type="password"
        autoComplete="off"
        placeholder={muapiSaved}
      />
      <TextField
        id="grok-key"
        name="grokSecret"
        label="Grok key"
        type="password"
        autoComplete="off"
        placeholder={grokSaved}
      />
      <p className="text-sm text-text-muted">Leave a key blank to keep the one already saved.</p>
      {state?.message ? (
        <p role="alert" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Save"}
      </PrimaryButton>
    </form>
  );
}
