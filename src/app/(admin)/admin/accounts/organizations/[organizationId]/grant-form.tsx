"use client";

import { useActionState, useState } from "react";
import { PrimaryButton } from "../../../../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../../../../components/ui/SecondaryButton";
import { grantPlan, withdrawPlan, type BillingActionState } from "../../../billing/actions";

const initialState: BillingActionState = null;

const selectClass =
  "h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

const reasonClass =
  "min-h-24 w-full rounded-control border border-border bg-raised px-3 py-2 text-sm font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent";

export function GrantPlanForm({ organizationId }: { organizationId: string }) {
  const [state, action, pending] = useActionState(grantPlan, initialState);
  const [term, setTerm] = useState("months");
  const unlimited = term === "unlimited";

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="organizationId" value={organizationId} />
      <label htmlFor={`grant-plan-${organizationId}`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Plan
        <select
          id={`grant-plan-${organizationId}`}
          name="planInterval"
          defaultValue="monthly"
          className={selectClass}
        >
          <option value="monthly">Monthly</option>
          <option value="annual">Annual</option>
        </select>
      </label>
      <label htmlFor={`grant-term-${organizationId}`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Length
        <select
          id={`grant-term-${organizationId}`}
          name="term"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          className={selectClass}
        >
          <option value="months">Months</option>
          <option value="years">Years</option>
          <option value="unlimited">Unlimited</option>
        </select>
      </label>
      {unlimited ? null : (
        <label
          htmlFor={`grant-quantity-${organizationId}`}
          className="flex w-full flex-col gap-2 text-sm font-medium text-text"
        >
          Number
          <input
            id={`grant-quantity-${organizationId}`}
            name="quantity"
            type="number"
            inputMode="numeric"
            min={1}
            max={term === "years" ? 50 : 120}
            step={1}
            required
            className="h-10 w-full rounded-control border border-border bg-raised px-3 font-normal text-text outline-none focus-visible:ring-2 focus-visible:ring-accent"
          />
        </label>
      )}
      <label htmlFor={`grant-reason-${organizationId}`} className="flex w-full flex-col gap-2 text-sm font-medium text-text">
        Reason
        <textarea
          id={`grant-reason-${organizationId}`}
          name="reason"
          className={reasonClass}
          required
          maxLength={500}
        />
      </label>
      <p className="text-sm text-text-muted">
        Grants a monthly or annual plan for a number of months, a number of years, or with no end
        date. This does not start a Paystack charge.
      </p>
      {state?.message ? (
        <p role="status" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={pending} className="self-start">
        {pending ? "Granting…" : "Grant plan"}
      </PrimaryButton>
    </form>
  );
}

export function WithdrawGrantForm({
  organizationId,
  grantId,
}: {
  organizationId: string;
  grantId: string;
}) {
  const [state, action, pending] = useActionState(withdrawPlan, initialState);

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="grantId" value={grantId} />
      <SecondaryButton type="submit" size="compact" disabled={pending}>
        {pending ? "Withdrawing…" : "Withdraw"}
      </SecondaryButton>
      {state?.message ? (
        <p role="status" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
