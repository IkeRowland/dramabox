"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { TextField } from "../../../../components/ui/TextField";
import { saveMonthlyPrice, type BillingActionState } from "./actions";

const initialState: BillingActionState = null;

export function BillingPriceForm({
  monthlyAmountMinor,
  currency,
}: {
  monthlyAmountMinor: number | null;
  currency: string | null;
}) {
  const [state, action, pending] = useActionState(saveMonthlyPrice, initialState);

  return (
    <form action={action} className="flex max-w-md flex-col gap-3">
      <TextField
        id="monthly-amount"
        name="monthlyAmountMinor"
        label="Monthly amount in minor units"
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        defaultValue={monthlyAmountMinor === null ? "" : String(monthlyAmountMinor)}
        required
      />
      <TextField
        id="monthly-currency"
        name="currency"
        label="Currency"
        type="text"
        defaultValue={currency ?? ""}
        required
        maxLength={3}
      />
      <p className="text-sm text-text-muted">
        The annual charge is this amount times ten. The annual period is twelve months. The annual plan is two months
        off.
      </p>
      {state?.message ? (
        <p role="alert" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save monthly price"}
      </PrimaryButton>
    </form>
  );
}
