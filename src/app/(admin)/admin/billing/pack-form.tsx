"use client";

import { useActionState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../../components/ui/SecondaryButton";
import { TextField } from "../../../../components/ui/TextField";
import type { CreditPack } from "../../../../lib/billing/store";
import { savePack, type BillingActionState } from "./actions";

const initialState: BillingActionState = null;

export function PackFields({
  idPrefix,
  pack,
}: {
  idPrefix: string;
  pack: CreditPack | null;
}) {
  return (
    <>
      <input type="hidden" name="packId" value={pack?.id ?? ""} />
      <TextField
        id={`${idPrefix}-price`}
        name="paystackAmountSubunit"
        label="Price in subunits"
        type="number"
        inputMode="numeric"
        min={1}
        step={1}
        defaultValue={pack ? String(pack.paystackAmountSubunit) : ""}
        required
      />
      <TextField
        id={`${idPrefix}-currency`}
        name="currency"
        label="Currency"
        type="text"
        defaultValue={pack?.currency ?? ""}
        required
        maxLength={3}
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="NGN"
      />
      <TextField
        id={`${idPrefix}-credits`}
        name="credits"
        label="Credits"
        type="number"
        inputMode="decimal"
        min={0.0001}
        step="any"
        defaultValue={pack?.credits ?? ""}
        required
      />
      <label className="flex items-center gap-2 text-sm font-medium text-text">
        <input type="checkbox" name="active" value="on" defaultChecked={pack?.active ?? true} />
        Active
      </label>
      <p className="text-sm text-text-muted">
        Checkout lists active packs only. Retiring sets the pack inactive and leaves ledger rows
        already posted unchanged.
      </p>
    </>
  );
}

export function AddPackForm() {
  const [state, action, pending] = useActionState(savePack, initialState);

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="intent" value="save" />
      <PackFields idPrefix="new-pack" pack={null} />
      {state?.message ? (
        <p role="status" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
      <PrimaryButton type="submit" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Add pack"}
      </PrimaryButton>
    </form>
  );
}

export function EditPackForm({ pack }: { pack: CreditPack }) {
  const [state, action, pending] = useActionState(savePack, initialState);
  const formKey = [
    pack.id,
    pack.paystackAmountSubunit,
    pack.currency,
    pack.credits,
    pack.active ? "active" : "retired",
    pack.retiredAt ?? "",
  ].join(":");

  return (
    <div className="flex flex-col gap-3">
      <form key={formKey} action={action} className="flex flex-col gap-3">
        <input type="hidden" name="intent" value="save" />
        <PackFields idPrefix={`pack-${pack.id}`} pack={pack} />
        <PrimaryButton type="submit" disabled={pending} className="self-start">
          {pending ? "Saving…" : "Save pack"}
        </PrimaryButton>
      </form>
      {pack.active ? (
        <form action={action}>
          <input type="hidden" name="intent" value="retire" />
          <input type="hidden" name="packId" value={pack.id} />
          <SecondaryButton type="submit" disabled={pending}>
            Retire
          </SecondaryButton>
        </form>
      ) : (
        <p className="text-sm text-text">Retired</p>
      )}
      {state?.message ? (
        <p role="status" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
