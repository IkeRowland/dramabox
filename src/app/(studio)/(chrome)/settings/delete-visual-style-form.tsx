"use client";

import { useActionState } from "react";
import { deleteVisualStyle, type SettingsActionState } from "./actions";

const initialState: SettingsActionState = null;

export function DeleteVisualStyleForm({ styleId }: { styleId: string }) {
  const [state, action, pending] = useActionState(deleteVisualStyle, initialState);

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="styleId" value={styleId} />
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
        {pending ? "Deleting…" : "Delete"}
      </button>
    </form>
  );
}
