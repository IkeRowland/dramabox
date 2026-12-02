"use client";

import { useActionState, useState } from "react";
import { PrimaryButton } from "../../../../components/ui/PrimaryButton";
import { SecondaryButton } from "../../../../components/ui/SecondaryButton";
import { applyAccessAction, type AccessActionState } from "./actions";

const initialState: AccessActionState = null;

export function ConfirmAccessAction({
  intent,
  label,
  copy,
  userId,
  organizationId,
  role,
}: {
  intent:
    | "suspend-user"
    | "restore-user"
    | "suspend-organization"
    | "restore-organization"
    | "set-role";
  label: string;
  copy: string;
  userId?: string;
  organizationId?: string;
  role?: "owner" | "member";
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(applyAccessAction, initialState);

  if (!open) {
    return (
      <SecondaryButton type="button" onClick={() => setOpen(true)}>
        {label}
      </SecondaryButton>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3">
      <p className="text-sm text-text">{copy}</p>
      <input type="hidden" name="confirm" value="yes" />
      <input type="hidden" name="intent" value={intent} />
      {userId ? <input type="hidden" name="userId" value={userId} /> : null}
      {organizationId ? <input type="hidden" name="organizationId" value={organizationId} /> : null}
      {role ? <input type="hidden" name="role" value={role} /> : null}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton type="submit" disabled={pending}>
          {pending ? "Saving…" : "Confirm"}
        </PrimaryButton>
        <SecondaryButton type="button" onClick={() => setOpen(false)} disabled={pending}>
          Cancel
        </SecondaryButton>
      </div>
      {state?.message ? (
        <p role="status" className="text-sm text-text">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
