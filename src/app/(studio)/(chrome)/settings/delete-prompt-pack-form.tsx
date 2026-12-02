"use client";

import { useActionState } from "react";
import { deletePromptPack, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

export function DeletePromptPackForm({
  packId,
  name,
  actionLabel = "Delete",
}: {
  packId: string;
  name: string;
  actionLabel?: string;
}) {
  const [state, action, pending] = useActionState(deletePromptPack, initialState);

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="packId" value={packId} />
      {state?.message ? (
        <p role="alert" className="text-sm">
          {state.message}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-foreground px-3 py-1.5 text-sm font-medium disabled:opacity-60"
      >
        {pending ? "Deleting…" : `${actionLabel} ${name}`}
      </button>
    </form>
  );
}
