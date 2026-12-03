"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { TextField } from "../../../../components/ui/TextField";
import { postAdjustment, type BillingActionState } from "./actions";

const initialState: BillingActionState = null;

const selectClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

const reasonClass =
  "min-h-24 w-full rounded-control border border-border bg-raised px-3 py-2 text-sm font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function AdjustForm({
  organizationId,
  operatorReference,
}: {
  organizationId: string;
  operatorReference: string;
}) {
  const [state, action, pending] = useActionState(postAdjustment, initialState);

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="operatorReference" value={operatorReference} />
      <label htmlFor={`adjust-kind-${organizationId}`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Kind
        <select id={`adjust-kind-${organizationId}`} name="kind" defaultValue="grant" className={selectClass}>
          <option value="grant">Grant</option>
          <option value="void">Void</option>
        </select>
      </label>
      <label htmlFor={`adjust-balance-${organizationId}`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Balance
        <select
          id={`adjust-balance-${organizationId}`}
          name="balanceKind"
          defaultValue="sandbox"
          className={selectClass}
        >
          <option value="sandbox">Sandbox</option>
          <option value="live">Live</option>
        </select>
      </label>
      <TextField
        id={`adjust-credits-${organizationId}`}
        name="credits"
        label="Credits"
        type="number"
        inputMode="decimal"
        min={0.0001}
        step="any"
        required
      />
      <label htmlFor={`adjust-reason-${organizationId}`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Reason
        <textarea
          id={`adjust-reason-${organizationId}`}
          name="reason"
          className={reasonClass}
          required
          maxLength={500}
        />
      </label>
      <p className="text-sm text-text-muted">
        A grant or a void is appended to the ledger with this reason. The balance is the ledger
        sum. This does not start a Paystack charge.
      </p>
      {state?.message ? (
        <p role="status" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={pending} className="self-start">
        {pending ? "Posting…" : "Post adjustment"}
      </PrimaryButton>
    </form>
  );
}
